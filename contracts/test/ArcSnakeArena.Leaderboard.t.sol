// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ArcSnakeArenaTestBase} from "./ArcSnakeArena.Base.t.sol";
import {ArcSnakeArena} from "../ArcSnakeArena.sol";

contract ArcSnakeArenaLeaderboardTest is ArcSnakeArenaTestBase {
    function _p(uint256 i) internal pure returns (address) {
        return address(uint160(0x1000 + i));
    }

    function _board() internal view returns (ArcSnakeArena.LeaderboardEntry[] memory) {
        return arena.getLeaderboard();
    }

    /// Fill the board with players 1..10 scoring 100,200,...,1000.
    function _fillTen() internal {
        for (uint256 i = 1; i <= 10; i++) {
            _play(_p(i), uint32(i * 100));
        }
    }

    function test_Leaderboard_EmptyInitially() public view {
        assertEq(_board().length, 0);
        assertEq(arena.rankOf(alice), 0);
        assertEq(arena.LEADERBOARD_SIZE(), 10);
    }

    function test_Leaderboard_DescendingOrderAndRanks() public {
        _play(alice, 100);
        _play(bob, 300);
        _play(carol, 200);
        ArcSnakeArena.LeaderboardEntry[] memory lb = _board();
        assertEq(lb.length, 3);
        assertEq(lb[0].player, bob);
        assertEq(lb[1].player, carol);
        assertEq(lb[2].player, alice);
        assertEq(lb[0].bestScore, 300);
        assertEq(lb[1].bestScore, 200);
        assertEq(lb[2].bestScore, 100);
        assertEq(arena.rankOf(bob), 1);
        assertEq(arena.rankOf(carol), 2);
        assertEq(arena.rankOf(alice), 3);
        assertEq(arena.rankOf(makeAddr("nobody")), 0);
    }

    function test_Leaderboard_EntryCarriesLiveStats() public {
        vm.roll(55);
        _play(alice, 100, 3, 2);
        _play(alice, 50, 3, 2);
        ArcSnakeArena.LeaderboardEntry[] memory lb = _board();
        assertEq(lb[0].player, alice);
        assertEq(lb[0].totalGames, 2);
        assertEq(lb[0].bestScoreBlock, 55);
        assertEq(lb[0].achievements, 1);
    }

    function test_Leaderboard_TieEarlierKeepsPriority_SameBlock() public {
        _play(alice, 100);
        _play(bob, 100);
        _play(carol, 100);
        ArcSnakeArena.LeaderboardEntry[] memory lb = _board();
        assertEq(lb[0].player, alice);
        assertEq(lb[1].player, bob);
        assertEq(lb[2].player, carol);
    }

    function test_Leaderboard_TieEarlierKeepsPriority_DifferentBlocks() public {
        vm.roll(10);
        _play(bob, 100);
        vm.roll(20);
        _play(alice, 100);
        assertEq(arena.rankOf(bob), 1);
        assertEq(arena.rankOf(alice), 2);
    }

    function test_Leaderboard_TieInsertedBelowHigherAboveLower() public {
        _play(alice, 300);
        _play(bob, 100);
        _play(carol, 300);
        assertEq(arena.rankOf(alice), 1);
        assertEq(arena.rankOf(carol), 2);
        assertEq(arena.rankOf(bob), 3);
    }

    function test_Leaderboard_ImprovingOwnScoreMovesUpNoDuplicate() public {
        _play(alice, 100);
        _play(bob, 200);
        _play(carol, 300);
        _play(alice, 250);
        ArcSnakeArena.LeaderboardEntry[] memory lb = _board();
        assertEq(lb.length, 3);
        assertEq(lb[0].player, carol);
        assertEq(lb[1].player, alice);
        assertEq(lb[2].player, bob);
        assertEq(lb[1].bestScore, 250);
        _play(alice, 999);
        lb = _board();
        assertEq(lb.length, 3);
        assertEq(lb[0].player, alice);
        assertEq(arena.rankOf(alice), 1);
    }

    function test_Leaderboard_TopPlayerImprovingStaysTopNoDuplicate() public {
        _play(alice, 100);
        _play(alice, 200);
        _play(alice, 300);
        assertEq(_board().length, 1);
        assertEq(_board()[0].bestScore, 300);
    }

    function test_Leaderboard_ImprovingToTieStaysBehindEarlier() public {
        _play(alice, 100);
        _play(bob, 200);
        _play(alice, 200); // ties bob; bob achieved 200 first
        assertEq(arena.rankOf(bob), 1);
        assertEq(arena.rankOf(alice), 2);
        assertEq(_board().length, 2);
    }

    function test_Leaderboard_LowerOrEqualResubmitDoesNotChangeRank() public {
        _play(alice, 200);
        _play(bob, 100);
        _play(bob, 100);
        _play(bob, 50);
        assertEq(arena.rankOf(alice), 1);
        assertEq(arena.rankOf(bob), 2);
        assertEq(_board().length, 2);
    }

    function test_Leaderboard_CapsAtTen() public {
        _fillTen();
        ArcSnakeArena.LeaderboardEntry[] memory lb = _board();
        assertEq(lb.length, 10);
        assertEq(lb[0].player, _p(10));
        assertEq(lb[9].player, _p(1));
    }

    function test_Leaderboard_EleventhBelowLowestNotRanked() public {
        _fillTen();
        _play(_p(11), 50);
        assertEq(arena.rankOf(_p(11)), 0);
        assertEq(_board().length, 10);
        assertEq(arena.rankOf(_p(1)), 10);
        assertTrue(arena.isRegistered(_p(11)));
    }

    function test_Leaderboard_EleventhEqualToLowestNotRanked() public {
        _fillTen();
        _play(_p(11), 100); // ties lowest; earlier keeps priority
        assertEq(arena.rankOf(_p(11)), 0);
        assertEq(arena.rankOf(_p(1)), 10);
        assertEq(_board().length, 10);
    }

    function test_Leaderboard_EleventhAboveLowestEvictsLowest() public {
        _fillTen();
        _play(_p(11), 550);
        ArcSnakeArena.LeaderboardEntry[] memory lb = _board();
        assertEq(lb.length, 10);
        assertEq(arena.rankOf(_p(1)), 0); // evicted
        assertEq(arena.rankOf(_p(11)), 6); // 1000..600 = 5 above
        assertEq(lb[5].player, _p(11));
        assertEq(lb[9].player, _p(2));
        // evicted player's stats remain
        assertEq(arena.getPlayer(_p(1)).bestScore, 100);
    }

    function test_Leaderboard_EleventhBecomesTop() public {
        _fillTen();
        _play(_p(11), 5000);
        assertEq(arena.rankOf(_p(11)), 1);
        assertEq(arena.rankOf(_p(1)), 0);
        assertEq(_board().length, 10);
        assertEq(_board()[9].player, _p(2));
    }

    function test_Leaderboard_EvictedPlayerCanReturn() public {
        _fillTen();
        _play(_p(11), 550);
        _play(_p(1), 700);
        assertEq(arena.rankOf(_p(1)), 5); // 1000,900,800 and the earlier 700 above
        assertEq(arena.rankOf(_p(2)), 0); // now the lowest got evicted
        assertEq(_board().length, 10);
    }

    function test_Leaderboard_LowestImprovingWhenFullMovesUpNoDuplicate() public {
        _fillTen();
        _play(_p(1), 450);
        ArcSnakeArena.LeaderboardEntry[] memory lb = _board();
        assertEq(lb.length, 10);
        assertEq(arena.rankOf(_p(1)), 7); // 1000..500 = 6 above
        _assertSortedUnique(lb);
    }

    function test_Leaderboard_FullBoardTopImprovesNoDuplicate() public {
        _fillTen();
        _play(_p(10), 2000);
        ArcSnakeArena.LeaderboardEntry[] memory lb = _board();
        assertEq(lb.length, 10);
        assertEq(lb[0].player, _p(10));
        _assertSortedUnique(lb);
    }

    function test_Leaderboard_ZeroScoreNeverRanked() public {
        _play(alice, 0);
        assertEq(arena.rankOf(alice), 0);
        assertEq(_board().length, 0);
    }

    function _assertSortedUnique(ArcSnakeArena.LeaderboardEntry[] memory lb) internal pure {
        for (uint256 i = 0; i < lb.length; i++) {
            if (i > 0) assertGe(lb[i - 1].bestScore, lb[i].bestScore);
            for (uint256 j = i + 1; j < lb.length; j++) {
                assertTrue(lb[i].player != lb[j].player, "duplicate player");
            }
        }
    }

    // ───────── Fuzz ─────────

    uint256 internal constant POOL = 15;

    /// Random sequence of games across a pool of 15 players: after EVERY game the board must be sorted
    /// descending, have no duplicates, be capped at 10, and contain the true top scorers.
    function testFuzz_Leaderboard_SortedNoDuplicatesTopSet(uint256 seed, uint8 nGames) public {
        uint256 n = bound(nGames, 1, 60);
        uint32[15] memory best;
        for (uint256 g = 0; g < n; g++) {
            uint256 r = uint256(keccak256(abi.encode(seed, g)));
            uint256 idx = r % POOL;
            uint32 score = uint32((r >> 32) % 2000); // includes 0 and ties via small range
            _play(_p(idx), score);
            if (score > best[idx]) best[idx] = score;

            ArcSnakeArena.LeaderboardEntry[] memory lb = _board();
            _assertSortedUnique(lb);
            assertLe(lb.length, 10);

            uint256 positive;
            for (uint256 i = 0; i < POOL; i++) {
                if (best[i] > 0) positive++;
            }
            assertEq(lb.length, positive > 10 ? 10 : positive, "length");

            uint32 minOnBoard = lb.length == 0 ? 0 : lb[lb.length - 1].bestScore;
            for (uint256 i = 0; i < POOL; i++) {
                uint8 rank = arena.rankOf(_p(i));
                if (rank != 0) {
                    assertEq(lb[rank - 1].player, _p(i));
                    assertEq(lb[rank - 1].bestScore, best[i]);
                } else if (lb.length == 10) {
                    // player off a full board can't beat the lowest ranked
                    assertLe(best[i], minOnBoard);
                } else {
                    assertEq(best[i], 0);
                }
            }
        }
    }
}
