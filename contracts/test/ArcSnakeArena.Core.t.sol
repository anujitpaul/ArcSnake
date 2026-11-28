// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ArcSnakeArenaTestBase} from "./ArcSnakeArena.Base.t.sol";
import {ArcSnakeArena} from "../ArcSnakeArena.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

contract ArcSnakeArenaCoreTest is ArcSnakeArenaTestBase {
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    // ───────── Deployment ─────────

    function test_Deploy_SetsOwnerAndSigner() public view {
        assertEq(arena.owner(), owner);
        assertEq(arena.scoreSigner(), signer);
        assertEq(arena.totalPlayers(), 0);
        assertFalse(arena.paused());
        assertEq(arena.getLeaderboard().length, 0);
    }

    function test_Deploy_ZeroSignerReverts() public {
        vm.expectRevert(ArcSnakeArena.InvalidScoreSigner.selector);
        new ArcSnakeArena(owner, address(0));
    }

    function test_Deploy_ZeroOwnerReverts() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
        new ArcSnakeArena(address(0), signer);
    }

    // ───────── EIP-712 digest ─────────

    function test_HashAttestation_MatchesManualEip712Digest() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("ArcSnakeArena"),
                keccak256("1"),
                block.chainid,
                address(arena)
            )
        );
        assertEq(arena.domainSeparator(), domain);
        bytes32 structHash = keccak256(
            abi.encode(
                arena.SCORE_ATTESTATION_TYPEHASH(),
                a.player,
                a.score,
                a.foodCollected,
                a.level,
                a.difficulty,
                a.sessionId,
                a.deadline
            )
        );
        assertEq(arena.hashAttestation(a), keccak256(abi.encodePacked("\x19\x01", domain, structHash)));
    }

    // ───────── registerPlayer ─────────

    function test_RegisterPlayer_HappyPath() public {
        vm.expectEmit(true, false, false, false, address(arena));
        emit PlayerRegistered(alice);
        vm.prank(alice);
        arena.registerPlayer();
        assertTrue(arena.isRegistered(alice));
        assertEq(arena.totalPlayers(), 1);
        ArcSnakeArena.PlayerStats memory s = arena.getPlayer(alice);
        assertTrue(s.registered);
        assertEq(s.totalGames, 0);
        assertEq(s.bestScore, 0);
    }

    function test_RegisterPlayer_TwiceReverts() public {
        vm.prank(alice);
        arena.registerPlayer();
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.AlreadyRegistered.selector);
        arena.registerPlayer();
        assertEq(arena.totalPlayers(), 1);
    }

    function test_RegisterPlayer_WhenPausedReverts() public {
        vm.prank(owner);
        arena.pause();
        vm.prank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        arena.registerPlayer();
    }

    function test_Submit_AfterRegisterDoesNotDoubleRegister() public {
        vm.prank(alice);
        arena.registerPlayer();
        _submit(_defaultAtt(alice));
        assertEq(arena.totalPlayers(), 1);
    }

    // ───────── submitVerifiedScore happy path ─────────

    function test_Submit_HappyPath_StatsEventsAutoRegister() public {
        ArcSnakeArena.ScoreAttestation memory a = _att(
            alice, 300, 40, 5, 2, keccak256("s1"), uint64(block.timestamp + 100)
        );
        bytes memory sig = _sign(signerPk, a);
        assertFalse(arena.isRegistered(alice));

        vm.expectEmit(true, false, false, false, address(arena));
        emit PlayerRegistered(alice);
        vm.expectEmit(true, false, false, true, address(arena));
        emit AchievementUnlocked(alice, 0);
        vm.expectEmit(true, true, false, true, address(arena));
        emit ScoreSubmitted(alice, keccak256("s1"), 300, 40, 5, 2, true, 1);
        vm.roll(777);
        vm.prank(alice);
        arena.submitVerifiedScore(a, sig);

        ArcSnakeArena.PlayerStats memory s = arena.getPlayer(alice);
        assertTrue(s.registered);
        assertEq(s.bestScore, 300);
        assertEq(s.totalGames, 1);
        assertEq(s.totalFood, 40);
        assertEq(s.highestLevel, 5);
        assertEq(s.achievements, 1);
        assertEq(s.bestScoreBlock, 777);
        assertEq(arena.totalPlayers(), 1);
        assertTrue(arena.usedSessions(keccak256("s1")));
        assertEq(arena.rankOf(alice), 1);
    }

    function test_Submit_SecondLowerGame_AccumulatesButKeepsBest() public {
        vm.roll(10);
        _play(alice, 300, 10, 4);
        vm.roll(20);
        bytes32 sid = _freshSession();
        ArcSnakeArena.ScoreAttestation memory a = _att(alice, 100, 5, 2, 0, sid, uint64(block.timestamp + 1));
        bytes memory sig = _sign(signerPk, a);
        vm.expectEmit(true, true, false, true, address(arena));
        emit ScoreSubmitted(alice, sid, 100, 5, 2, 0, false, 2);
        vm.prank(alice);
        arena.submitVerifiedScore(a, sig);

        ArcSnakeArena.PlayerStats memory s = arena.getPlayer(alice);
        assertEq(s.bestScore, 300);
        assertEq(s.bestScoreBlock, 10);
        assertEq(s.totalGames, 2);
        assertEq(s.totalFood, 15);
        assertEq(s.highestLevel, 4);
        assertEq(arena.totalPlayers(), 1);
    }

    function test_Submit_EqualScoreIsNotNewBest() public {
        vm.roll(10);
        _play(alice, 300);
        vm.roll(20);
        _play(alice, 300);
        assertEq(arena.getPlayer(alice).bestScoreBlock, 10);
    }

    function test_Submit_ZeroScoreCountsGameButNotOnLeaderboard() public {
        _play(alice, 0, 5, 1);
        ArcSnakeArena.PlayerStats memory s = arena.getPlayer(alice);
        assertEq(s.totalGames, 1);
        assertEq(s.bestScore, 0);
        assertEq(arena.rankOf(alice), 0);
        assertEq(arena.getLeaderboard().length, 0);
        assertTrue(arena.isRegistered(alice));
    }

    function test_Submit_BoundaryValuesAccepted() public {
        _submit(_att(alice, arena.MAX_SCORE(), arena.MAX_FOOD_PER_GAME(), 1000, 2, _freshSession(), uint64(block.timestamp)));
        ArcSnakeArena.PlayerStats memory s = arena.getPlayer(alice);
        assertEq(s.bestScore, 1_000_000);
        assertEq(s.highestLevel, 1000);
        _submit(_att(bob, 1, 0, 1, 0, _freshSession(), uint64(block.timestamp)));
        assertEq(arena.getPlayer(bob).bestScore, 1);
    }

    // ───────── submit reverts ─────────

    function test_Submit_WrongPlayerReverts() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        bytes memory sig = _sign(signerPk, a);
        vm.prank(bob);
        vm.expectRevert(ArcSnakeArena.PlayerMismatch.selector);
        arena.submitVerifiedScore(a, sig);
    }

    function test_Submit_DeadlineBoundaryInclusive() public {
        uint64 dl = uint64(block.timestamp + 50);
        ArcSnakeArena.ScoreAttestation memory a = _att(alice, 10, 1, 1, 0, _freshSession(), dl);
        vm.warp(dl); // exactly at deadline: OK
        _submit(a);
        assertEq(arena.getPlayer(alice).totalGames, 1);
    }

    function test_Submit_OneSecondAfterDeadlineReverts() public {
        uint64 dl = uint64(block.timestamp + 50);
        ArcSnakeArena.ScoreAttestation memory a = _att(alice, 10, 1, 1, 0, _freshSession(), dl);
        bytes memory sig = _sign(signerPk, a);
        vm.warp(uint256(dl) + 1);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.AttestationExpired.selector);
        arena.submitVerifiedScore(a, sig);
    }

    function test_Submit_DuplicateSessionSamePlayerReverts() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        _submit(a);
        bytes memory sig = _sign(signerPk, a);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.SessionAlreadyUsed.selector);
        arena.submitVerifiedScore(a, sig);
        assertEq(arena.getPlayer(alice).totalGames, 1);
    }

    function test_Submit_DuplicateSessionAcrossPlayersReverts() public {
        bytes32 sid = keccak256("shared");
        uint64 dl = uint64(block.timestamp + 100);
        _submit(_att(alice, 10, 1, 1, 0, sid, dl));
        ArcSnakeArena.ScoreAttestation memory b = _att(bob, 20, 1, 1, 0, sid, dl);
        bytes memory sig = _sign(signerPk, b);
        vm.prank(bob);
        vm.expectRevert(ArcSnakeArena.SessionAlreadyUsed.selector);
        arena.submitVerifiedScore(b, sig);
        assertFalse(arena.isRegistered(bob));
    }

    function test_Submit_InvalidDifficultyReverts() public {
        ArcSnakeArena.ScoreAttestation memory a = _att(alice, 10, 1, 1, 3, _freshSession(), uint64(block.timestamp));
        bytes memory sig = _sign(signerPk, a);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.InvalidDifficulty.selector);
        arena.submitVerifiedScore(a, sig);
    }

    function test_Submit_ScoreOverMaxReverts() public {
        ArcSnakeArena.ScoreAttestation memory a =
            _att(alice, arena.MAX_SCORE() + 1, 1, 1, 0, _freshSession(), uint64(block.timestamp));
        bytes memory sig = _sign(signerPk, a);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.ScoreOutOfBounds.selector);
        arena.submitVerifiedScore(a, sig);
    }

    function test_Submit_FoodOverMaxReverts() public {
        ArcSnakeArena.ScoreAttestation memory a =
            _att(alice, 1, arena.MAX_FOOD_PER_GAME() + 1, 1, 0, _freshSession(), uint64(block.timestamp));
        bytes memory sig = _sign(signerPk, a);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.FoodOutOfBounds.selector);
        arena.submitVerifiedScore(a, sig);
    }

    function test_Submit_LevelZeroReverts() public {
        ArcSnakeArena.ScoreAttestation memory a = _att(alice, 1, 1, 0, 0, _freshSession(), uint64(block.timestamp));
        bytes memory sig = _sign(signerPk, a);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.LevelOutOfBounds.selector);
        arena.submitVerifiedScore(a, sig);
    }

    function test_Submit_Level1001Reverts() public {
        ArcSnakeArena.ScoreAttestation memory a = _att(alice, 1, 1, 1001, 0, _freshSession(), uint64(block.timestamp));
        bytes memory sig = _sign(signerPk, a);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.LevelOutOfBounds.selector);
        arena.submitVerifiedScore(a, sig);
    }

    function test_Submit_WrongSignerReverts() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        bytes memory sig = _sign(otherPk, a);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.InvalidSignature.selector);
        arena.submitVerifiedScore(a, sig);
    }

    function test_Submit_GarbageSignatureReverts() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        vm.startPrank(alice);
        vm.expectRevert(ArcSnakeArena.InvalidSignature.selector);
        arena.submitVerifiedScore(a, hex"");
        vm.expectRevert(ArcSnakeArena.InvalidSignature.selector);
        arena.submitVerifiedScore(a, hex"deadbeef");
        vm.expectRevert(ArcSnakeArena.InvalidSignature.selector);
        arena.submitVerifiedScore(a, new bytes(65));
        vm.stopPrank();
    }

    function test_Submit_FailedSubmitDoesNotConsumeSession() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        bytes memory badSig = _sign(otherPk, a);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.InvalidSignature.selector);
        arena.submitVerifiedScore(a, badSig);
        assertFalse(arena.usedSessions(a.sessionId));
        _submit(a); // valid signature now works
    }

    function test_Submit_TamperedFieldsRevert() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        bytes memory sig = _sign(signerPk, a);

        // score
        ArcSnakeArena.ScoreAttestation memory t = _copy(a);
        t.score = a.score + 1;
        _expectBadSig(t, sig);
        // food
        t = _copy(a);
        t.foodCollected = a.foodCollected + 1;
        _expectBadSig(t, sig);
        // level
        t = _copy(a);
        t.level = a.level + 1;
        _expectBadSig(t, sig);
        // difficulty
        t = _copy(a);
        t.difficulty = 0;
        _expectBadSig(t, sig);
        // sessionId
        t = _copy(a);
        t.sessionId = keccak256("other");
        _expectBadSig(t, sig);
        // deadline
        t = _copy(a);
        t.deadline = a.deadline + 1;
        _expectBadSig(t, sig);
    }

    function test_Submit_SignatureForOtherPlayerCannotBeReplayed() public {
        // Alice's attestation signed for alice; bob tampering `player` to himself fails the signature.
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        bytes memory sig = _sign(signerPk, a);
        ArcSnakeArena.ScoreAttestation memory t = _copy(a);
        t.player = bob;
        vm.prank(bob);
        vm.expectRevert(ArcSnakeArena.InvalidSignature.selector);
        arena.submitVerifiedScore(t, sig);
    }

    function test_Submit_WhenPausedReverts() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        bytes memory sig = _sign(signerPk, a);
        vm.prank(owner);
        arena.pause();
        vm.prank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        arena.submitVerifiedScore(a, sig);
    }

    // ───────── pause / unpause ─────────

    function test_PauseUnpause_OwnerFlow() public {
        vm.prank(owner);
        arena.pause();
        assertTrue(arena.paused());
        vm.prank(owner);
        arena.unpause();
        assertFalse(arena.paused());
        _submit(_defaultAtt(alice));
        assertEq(arena.getPlayer(alice).totalGames, 1);
    }

    function test_Pause_NonOwnerReverts() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        arena.pause();
    }

    function test_Unpause_NonOwnerReverts() public {
        vm.prank(owner);
        arena.pause();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        arena.unpause();
    }

    function test_Pause_WhenAlreadyPausedReverts() public {
        vm.startPrank(owner);
        arena.pause();
        vm.expectRevert(Pausable.EnforcedPause.selector);
        arena.pause();
        vm.stopPrank();
    }

    function test_Unpause_WhenNotPausedReverts() public {
        vm.prank(owner);
        vm.expectRevert(Pausable.ExpectedPause.selector);
        arena.unpause();
    }

    // ───────── setScoreSigner ─────────

    function test_SetScoreSigner_HappyPathAndOldSignerRejected() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        bytes memory oldSig = _sign(signerPk, a);
        address newSigner = vm.addr(otherPk);

        vm.expectEmit(true, true, false, false, address(arena));
        emit ScoreSignerUpdated(signer, newSigner);
        vm.prank(owner);
        arena.setScoreSigner(newSigner);
        assertEq(arena.scoreSigner(), newSigner);

        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.InvalidSignature.selector);
        arena.submitVerifiedScore(a, oldSig);

        // new signer's signature on same attestation works
        bytes memory newSig = _sign(otherPk, a);
        vm.prank(alice);
        arena.submitVerifiedScore(a, newSig);
        assertEq(arena.getPlayer(alice).totalGames, 1);
    }

    function test_SetScoreSigner_UsedSessionsPersistAcrossRotation() public {
        ArcSnakeArena.ScoreAttestation memory a = _defaultAtt(alice);
        _submit(a);
        vm.prank(owner);
        arena.setScoreSigner(vm.addr(otherPk));
        bytes memory newSig = _sign(otherPk, a);
        vm.prank(alice);
        vm.expectRevert(ArcSnakeArena.SessionAlreadyUsed.selector);
        arena.submitVerifiedScore(a, newSig);
    }

    function test_SetScoreSigner_NonOwnerReverts() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        arena.setScoreSigner(bob);
    }

    function test_SetScoreSigner_ZeroReverts() public {
        vm.prank(owner);
        vm.expectRevert(ArcSnakeArena.InvalidScoreSigner.selector);
        arena.setScoreSigner(address(0));
    }

    // ───────── Ownable2Step ─────────

    function test_Ownership_TwoStepTransfer() public {
        vm.expectEmit(true, true, false, false, address(arena));
        emit OwnershipTransferStarted(owner, bob);
        vm.prank(owner);
        arena.transferOwnership(bob);
        assertEq(arena.owner(), owner);
        assertEq(arena.pendingOwner(), bob);

        vm.expectEmit(true, true, false, false, address(arena));
        emit OwnershipTransferred(owner, bob);
        vm.prank(bob);
        arena.acceptOwnership();
        assertEq(arena.owner(), bob);
        assertEq(arena.pendingOwner(), address(0));

        // old owner lost power, new owner has it
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, owner));
        arena.pause();
        vm.prank(bob);
        arena.pause();
    }

    function test_Ownership_AcceptByNonPendingReverts() public {
        vm.prank(owner);
        arena.transferOwnership(bob);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, carol));
        arena.acceptOwnership();
    }

    function test_Ownership_TransferByNonOwnerReverts() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        arena.transferOwnership(alice);
    }

    function test_RenounceOwnership_RevertsForOwner() public {
        vm.prank(owner);
        vm.expectRevert(ArcSnakeArena.OwnershipRenunciationDisabled.selector);
        arena.renounceOwnership();
        assertEq(arena.owner(), owner);
    }

    function test_RenounceOwnership_NonOwnerRevertsUnauthorized() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        arena.renounceOwnership();
    }

    // ───────── helpers ─────────

    function _copy(ArcSnakeArena.ScoreAttestation memory a) internal pure returns (ArcSnakeArena.ScoreAttestation memory) {
        return _att(a.player, a.score, a.foodCollected, a.level, a.difficulty, a.sessionId, a.deadline);
    }

    function _expectBadSig(ArcSnakeArena.ScoreAttestation memory t, bytes memory sig) internal {
        vm.prank(t.player);
        vm.expectRevert(ArcSnakeArena.InvalidSignature.selector);
        arena.submitVerifiedScore(t, sig);
    }
}
