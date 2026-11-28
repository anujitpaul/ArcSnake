// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ArcSnakeArenaTestBase} from "./ArcSnakeArena.Base.t.sol";
import {ArcSnakeArena} from "../ArcSnakeArena.sol";
import {Vm} from "forge-std/Vm.sol";

contract ArcSnakeArenaAchievementsTest is ArcSnakeArenaTestBase {
    bytes32 internal constant ACH_SIG = keccak256("AchievementUnlocked(address,uint8)");

    function _bits(address p) internal view returns (uint16) {
        return arena.getPlayer(p).achievements;
    }

    /// Play a game while recording logs; returns how many times achievement `id` was emitted for `p`.
    function _playCount(address p, uint32 score, uint32 food, uint16 level, uint8 id) internal returns (uint256 n) {
        vm.recordLogs();
        _play(p, score, food, level);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; i < logs.length; i++) {
            if (
                logs[i].emitter == address(arena) && logs[i].topics[0] == ACH_SIG
                    && logs[i].topics[1] == bytes32(uint256(uint160(p))) && abi.decode(logs[i].data, (uint8)) == id
            ) n++;
        }
    }

    // bit 0 — first game
    function test_Ach0_FirstGameUnlocksOnceOnly() public {
        assertEq(_playCount(alice, 1, 0, 1, 0), 1);
        assertEq(_bits(alice), 1);
        assertEq(_playCount(alice, 1, 0, 1, 0), 0);
        assertEq(_bits(alice), 1);
    }

    function test_Ach0_ZeroScoreGameStillUnlocks() public {
        assertEq(_playCount(alice, 0, 0, 1, 0), 1);
        assertEq(_bits(alice), 1);
    }

    function test_Ach0_RegisterAloneDoesNotUnlock() public {
        vm.prank(alice);
        arena.registerPlayer();
        assertEq(_bits(alice), 0);
    }

    // bit 1 — food collector (total food >= 100)
    function test_Ach1_FoodCollectorAtExactThreshold() public {
        assertEq(_playCount(alice, 1, 99, 1, 1), 0);
        assertEq(_bits(alice) & 2, 0);
        assertEq(_playCount(alice, 1, 1, 1, 1), 1);
        assertEq(_bits(alice) & 2, 2);
        assertEq(_playCount(alice, 1, 50, 1, 1), 0);
    }

    function test_Ach1_SingleGameWith100Food() public {
        assertEq(_playCount(alice, 1, 100, 1, 1), 1);
    }

    // bit 2 — snake master (best >= 500)
    function test_Ach2_SnakeMasterAtExactThreshold() public {
        assertEq(_playCount(alice, 499, 0, 1, 2), 0);
        assertEq(_bits(alice) & 4, 0);
        assertEq(_playCount(alice, 500, 0, 1, 2), 1);
        assertEq(_bits(alice) & 4, 4);
        assertEq(_playCount(alice, 600, 0, 1, 2), 0);
    }

    // bit 3 — speed hunter (highest level >= 8)
    function test_Ach3_SpeedHunterAtExactThreshold() public {
        assertEq(_playCount(alice, 1, 0, 7, 3), 0);
        assertEq(_bits(alice) & 8, 0);
        assertEq(_playCount(alice, 1, 0, 8, 3), 1);
        assertEq(_bits(alice) & 8, 8);
        assertEq(_playCount(alice, 1, 0, 9, 3), 0);
    }

    // bit 4 — high score champion (best >= 1500)
    function test_Ach4_ChampionAtExactThreshold() public {
        assertEq(_playCount(alice, 1499, 0, 1, 4), 0);
        assertEq(_bits(alice) & 16, 0);
        assertEq(_playCount(alice, 1500, 0, 1, 4), 1);
        assertEq(_bits(alice) & 16, 16);
        assertEq(_playCount(alice, 1600, 0, 1, 4), 0);
    }

    function test_Ach_SingleGameUnlocksSeveralInOrder() public {
        ArcSnakeArena.ScoreAttestation memory a =
            _att(alice, 1500, 100, 8, 0, _freshSession(), uint64(block.timestamp + 1));
        bytes memory sig = _sign(signerPk, a);
        vm.expectEmit(true, false, false, true, address(arena));
        emit AchievementUnlocked(alice, 0);
        vm.expectEmit(true, false, false, true, address(arena));
        emit AchievementUnlocked(alice, 1);
        vm.expectEmit(true, false, false, true, address(arena));
        emit AchievementUnlocked(alice, 2);
        vm.expectEmit(true, false, false, true, address(arena));
        emit AchievementUnlocked(alice, 3);
        vm.expectEmit(true, false, false, true, address(arena));
        emit AchievementUnlocked(alice, 4);
        vm.prank(alice);
        arena.submitVerifiedScore(a, sig);
        assertEq(_bits(alice), 0x1F);
    }

    // bit 5 — arena legend (>= 25 games AND >= 500 food)
    function test_Ach5_LegendAtExactThresholds() public {
        for (uint256 i = 0; i < 24; i++) {
            assertEq(_playCount(alice, 1, 20, 1, 5), 0);
        }
        assertEq(arena.getPlayer(alice).totalFood, 480);
        // game 25 with total food exactly 500
        assertEq(_playCount(alice, 1, 20, 1, 5), 1);
        assertEq(_bits(alice) & 32, 32);
        assertEq(arena.getPlayer(alice).totalGames, 25);
        assertEq(arena.getPlayer(alice).totalFood, 500);
        assertEq(_playCount(alice, 1, 20, 1, 5), 0);
    }

    function test_Ach5_NotUnlockedWith25GamesButFoodJustBelow() public {
        for (uint256 i = 0; i < 25; i++) {
            _play(alice, 1, i == 24 ? 19 : 20, 1); // 24*20 + 19 = 499
        }
        assertEq(arena.getPlayer(alice).totalFood, 499);
        assertEq(_bits(alice) & 32, 0);
        // 26th game pushes food to 500 → unlock
        assertEq(_playCount(alice, 1, 1, 1, 5), 1);
    }

    function test_Ach5_NotUnlockedWith500FoodButFewerThan25Games() public {
        for (uint256 i = 0; i < 24; i++) {
            _play(alice, 1, 25, 1); // 600 food, 24 games
        }
        assertEq(arena.getPlayer(alice).totalFood, 600);
        assertEq(_bits(alice) & 32, 0);
        assertEq(_playCount(alice, 1, 0, 1, 5), 1); // 25th game
    }

    function test_Ach_ShownOnLeaderboardEntry() public {
        _play(alice, 600, 0, 1);
        ArcSnakeArena.LeaderboardEntry[] memory lb = arena.getLeaderboard();
        assertEq(lb[0].achievements, 1 | 4);
    }
}
