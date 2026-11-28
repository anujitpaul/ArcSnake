// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {ArcSnakeArena} from "../ArcSnakeArena.sol";

abstract contract ArcSnakeArenaTestBase is Test {
    ArcSnakeArena internal arena;

    address internal owner = makeAddr("owner");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    uint256 internal signerPk = 0xA11CE;
    address internal signer;
    uint256 internal otherPk = 0xB0B;

    uint256 internal sessionNonce;

    // Mirror of contract events for expectEmit.
    event PlayerRegistered(address indexed player);
    event AchievementUnlocked(address indexed player, uint8 achievementId);
    event ScoreSubmitted(
        address indexed player,
        bytes32 indexed sessionId,
        uint32 score,
        uint32 foodCollected,
        uint16 level,
        uint8 difficulty,
        bool newBest,
        uint32 totalGames
    );
    event ScoreSignerUpdated(address indexed oldSigner, address indexed newSigner);

    function setUp() public virtual {
        signer = vm.addr(signerPk);
        vm.warp(1_000_000);
        arena = new ArcSnakeArena(owner, signer);
    }

    function _att(address player, uint32 score, uint32 food, uint16 level, uint8 diff, bytes32 session, uint64 deadline)
        internal
        pure
        returns (ArcSnakeArena.ScoreAttestation memory)
    {
        return ArcSnakeArena.ScoreAttestation({
            player: player,
            score: score,
            foodCollected: food,
            level: level,
            difficulty: diff,
            sessionId: session,
            deadline: deadline
        });
    }

    function _sign(uint256 pk, ArcSnakeArena.ScoreAttestation memory a) internal view returns (bytes memory) {
        bytes32 digest = arena.hashAttestation(a);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _freshSession() internal returns (bytes32) {
        return keccak256(abi.encode("session", ++sessionNonce));
    }

    function _defaultAtt(address player) internal returns (ArcSnakeArena.ScoreAttestation memory) {
        return _att(player, 100, 10, 2, 1, _freshSession(), uint64(block.timestamp + 1 hours));
    }

    /// Sign with the current signer and submit as `a.player`.
    function _submit(ArcSnakeArena.ScoreAttestation memory a) internal {
        bytes memory sig = _sign(signerPk, a);
        vm.prank(a.player);
        arena.submitVerifiedScore(a, sig);
    }

    /// Submit a game with a fresh session, level 1, difficulty 0.
    function _play(address player, uint32 score, uint32 food, uint16 level) internal {
        _submit(_att(player, score, food, level, 0, _freshSession(), uint64(block.timestamp + 1 hours)));
    }

    function _play(address player, uint32 score) internal {
        _play(player, score, 0, 1);
    }
}
