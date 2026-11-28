// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

/// @title ArcSnakeArena
/// @notice Records backend-verified Snake results without fees, wagers, or asset transfers.
/// @dev The current score signer is trusted to replay games and attest to their results.
///      Signatures are bound to this deployment, chain, submitting player, and session.
///      A zero-score game counts toward stats but does not improve an initial best of zero.
contract ArcSnakeArena is EIP712, Ownable2Step, Pausable {
    struct ScoreAttestation {
        address player;
        uint32 score;
        uint32 foodCollected;
        uint16 level;
        uint8 difficulty;
        bytes32 sessionId;
        uint64 deadline;
    }

    struct PlayerStats {
        bool registered;
        uint32 bestScore;
        uint32 totalGames;
        uint64 totalFood;
        uint16 highestLevel;
        uint16 achievements;
        uint64 bestScoreBlock;
    }

    struct LeaderboardEntry {
        address player;
        uint32 bestScore;
        uint32 totalGames;
        uint16 achievements;
        uint64 bestScoreBlock;
    }

    /// @notice Maximum number of ranked players.
    uint8 public constant LEADERBOARD_SIZE = 10;
    /// @notice Exact EIP-712 type hash used for score verification.
    bytes32 public constant SCORE_ATTESTATION_TYPEHASH = keccak256(
        "ScoreAttestation(address player,uint32 score,uint32 foodCollected,uint16 level,uint8 difficulty,bytes32 sessionId,uint64 deadline)"
    );

    uint32 public constant MAX_SCORE = 1_000_000;
    uint32 public constant MAX_FOOD_PER_GAME = 100_000;
    uint16 public constant MIN_LEVEL = 1;
    uint16 public constant MAX_LEVEL = 1000;
    uint8 public constant MAX_DIFFICULTY = 2;

    uint32 public constant FIRST_GAME_THRESHOLD = 1;
    uint64 public constant FOOD_COLLECTOR_THRESHOLD = 100;
    uint32 public constant SNAKE_MASTER_THRESHOLD = 500;
    uint16 public constant SPEED_HUNTER_THRESHOLD = 8;
    uint32 public constant HIGH_SCORE_CHAMPION_THRESHOLD = 1500;
    uint32 public constant ARENA_LEGEND_GAMES_THRESHOLD = 25;
    uint64 public constant ARENA_LEGEND_FOOD_THRESHOLD = 500;

    /// @notice Current trusted EOA or ERC-1271 score signer.
    address public scoreSigner;
    /// @notice Globally consumed session identifiers, including those signed by former signers.
    mapping(bytes32 => bool) public usedSessions;
    /// @notice Number of distinct explicitly or automatically registered players.
    uint256 public totalPlayers;

    mapping(address => PlayerStats) private _players;
    address[10] private _leaderboard;
    uint8 private _leaderboardCount;

    error InvalidScoreSigner();
    error PlayerMismatch();
    error AttestationExpired();
    error SessionAlreadyUsed();
    error InvalidDifficulty();
    error ScoreOutOfBounds();
    error FoodOutOfBounds();
    error LevelOutOfBounds();
    error InvalidSignature();
    error AlreadyRegistered();
    error OwnershipRenunciationDisabled();

    /// @notice Emitted once when a player registers, explicitly or on their first verified game.
    /// @param player Newly registered player.
    event PlayerRegistered(address indexed player);

    /// @notice Emitted for each newly unlocked on-chain achievement.
    /// @param player Player who unlocked the achievement.
    /// @param achievementId Bit index: first game, food collector, snake master, speed hunter,
    ///        high score champion, or arena legend (0 through 5 respectively).
    event AchievementUnlocked(address indexed player, uint8 achievementId);

    /// @notice Emitted after a verified game has updated all player statistics.
    /// @param player Player who submitted their attestation.
    /// @param sessionId Globally unique consumed session identifier.
    /// @param score Verified score for this game.
    /// @param foodCollected Verified food collected in this game.
    /// @param level Verified level reached in this game.
    /// @param difficulty Verified difficulty, from 0 through 2.
    /// @param newBest Whether this game strictly improved the personal best.
    /// @param totalGames Player's updated verified game count.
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

    /// @notice Emitted when the owner replaces the trusted score signer.
    /// @param oldSigner Previously authorized signer.
    /// @param newSigner Newly authorized signer.
    event ScoreSignerUpdated(address indexed oldSigner, address indexed newSigner);

    /// @notice Initializes ownership and the score-signing authority.
    /// @dev A zero owner reverts with OpenZeppelin's OwnableInvalidOwner custom error.
    /// @param initialOwner Nonzero initial owner; subsequent transfers use two steps.
    /// @param initialScoreSigner Nonzero trusted EOA or ERC-1271 signer.
    constructor(address initialOwner, address initialScoreSigner)
        EIP712("ArcSnakeArena", "1")
        Ownable(initialOwner)
    {
        if (initialScoreSigner == address(0)) revert InvalidScoreSigner();
        scoreSigner = initialScoreSigner;
    }

    /// @notice Registers the caller without submitting a game; unavailable while paused.
    /// @dev Reverts with AlreadyRegistered for a previously registered caller.
    function registerPlayer() external whenNotPaused {
        if (_players[msg.sender].registered) revert AlreadyRegistered();
        _register(msg.sender);
    }

    /// @notice Records a game only with a valid current-signer attestation for the caller.
    /// @param a Backend-verified game result with an unused session and inclusive deadline.
    /// @param signature EIP-712 signature accepted by the current score signer.
    function submitVerifiedScore(ScoreAttestation calldata a, bytes calldata signature) external whenNotPaused {
        if (a.player != msg.sender) revert PlayerMismatch();
        if (block.timestamp > a.deadline) revert AttestationExpired();
        if (usedSessions[a.sessionId]) revert SessionAlreadyUsed();
        if (a.difficulty > MAX_DIFFICULTY) revert InvalidDifficulty();
        if (a.score > MAX_SCORE) revert ScoreOutOfBounds();
        if (a.foodCollected > MAX_FOOD_PER_GAME) revert FoodOutOfBounds();
        if (a.level < MIN_LEVEL || a.level > MAX_LEVEL) revert LevelOutOfBounds();
        if (!SignatureChecker.isValidSignatureNow(scoreSigner, _attestationDigest(a), signature)) {
            revert InvalidSignature();
        }

        // First state effect: consume the session before registration or statistics updates.
        // ERC-1271 validation above uses STATICCALL and cannot mutate state or reenter writes.
        usedSessions[a.sessionId] = true;
        PlayerStats storage stats = _players[msg.sender];
        if (!stats.registered) _register(msg.sender);

        stats.totalGames += 1;
        stats.totalFood += a.foodCollected;
        if (a.level > stats.highestLevel) stats.highestLevel = a.level;

        bool newBest = a.score > stats.bestScore;
        if (newBest) {
            stats.bestScore = a.score;
            stats.bestScoreBlock = SafeCast.toUint64(block.number);
            _updateLeaderboard(msg.sender);
        }
        _updateAchievements(msg.sender, stats);

        emit ScoreSubmitted(
            msg.sender, a.sessionId, a.score, a.foodCollected, a.level, a.difficulty, newBest, stats.totalGames
        );
    }

    /// @notice Returns the complete verified statistics for a player (zeroed if unregistered).
    /// @param player Address to inspect.
    /// @return Player statistics, including computed achievement bits.
    function getPlayer(address player) external view returns (PlayerStats memory) {
        return _players[player];
    }

    /// @notice Returns whether an address has explicitly or automatically registered.
    function isRegistered(address player) external view returns (bool) {
        return _players[player].registered;
    }

    /// @notice Returns ranked entries in descending score order, with live statistics.
    /// @dev Equal scores retain achievement order, including within the same block.
    function getLeaderboard() external view returns (LeaderboardEntry[] memory entries) {
        uint256 count = _leaderboardCount;
        entries = new LeaderboardEntry[](count);
        for (uint256 i = 0; i < count; ++i) {
            address player = _leaderboard[i];
            PlayerStats storage stats = _players[player];
            entries[i] = LeaderboardEntry(
                player, stats.bestScore, stats.totalGames, stats.achievements, stats.bestScoreBlock
            );
        }
    }

    /// @notice Returns a player's one-based rank, or zero when absent from the top ten.
    function rankOf(address player) external view returns (uint8) {
        for (uint8 i = 0; i < _leaderboardCount; ++i) {
            if (_leaderboard[i] == player) return i + 1;
        }
        return 0;
    }

    /// @notice Replaces the trusted signer without changing scores or clearing consumed sessions.
    /// @param newSigner Nonzero EOA or ERC-1271 signer authorized for future submissions.
    function setScoreSigner(address newSigner) external onlyOwner {
        if (newSigner == address(0)) revert InvalidScoreSigner();
        address oldSigner = scoreSigner;
        scoreSigner = newSigner;
        emit ScoreSignerUpdated(oldSigner, newSigner);
    }

    /// @notice Pauses registration and verified score submissions; owner only.
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Resumes registration and verified score submissions; owner only.
    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Always reverts to prevent permanent loss of the administrative authority.
    function renounceOwnership() public override onlyOwner {
        revert OwnershipRenunciationDisabled();
    }

    /// @notice Returns the deployment- and chain-bound EIP-712 domain separator.
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    /// @notice Returns an attestation's EIP-712 signing digest without validating its contents.
    /// @param a Attestation to hash for backend signing or debugging.
    function hashAttestation(ScoreAttestation calldata a) external view returns (bytes32) {
        return _attestationDigest(a);
    }

    function _attestationDigest(ScoreAttestation calldata a) private view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                SCORE_ATTESTATION_TYPEHASH,
                a.player,
                a.score,
                a.foodCollected,
                a.level,
                a.difficulty,
                a.sessionId,
                a.deadline
            )
        );
        return _hashTypedDataV4(structHash);
    }

    function _register(address player) private {
        _players[player].registered = true;
        totalPlayers += 1;
        emit PlayerRegistered(player);
    }

    function _updateAchievements(address player, PlayerStats storage stats) private {
        if (stats.totalGames >= FIRST_GAME_THRESHOLD) _unlock(player, stats, 0);
        if (stats.totalFood >= FOOD_COLLECTOR_THRESHOLD) _unlock(player, stats, 1);
        if (stats.bestScore >= SNAKE_MASTER_THRESHOLD) _unlock(player, stats, 2);
        if (stats.highestLevel >= SPEED_HUNTER_THRESHOLD) _unlock(player, stats, 3);
        if (stats.bestScore >= HIGH_SCORE_CHAMPION_THRESHOLD) _unlock(player, stats, 4);
        if (stats.totalGames >= ARENA_LEGEND_GAMES_THRESHOLD && stats.totalFood >= ARENA_LEGEND_FOOD_THRESHOLD) {
            _unlock(player, stats, 5);
        }
    }

    function _unlock(address player, PlayerStats storage stats, uint8 achievementId) private {
        uint16 bit = uint16(1) << achievementId;
        if ((stats.achievements & bit) == 0) {
            stats.achievements |= bit;
            emit AchievementUnlocked(player, achievementId);
        }
    }

    function _updateLeaderboard(address player) private {
        uint256 count = _leaderboardCount;

        // Remove an existing entry first so the improved best cannot create a duplicate.
        for (uint256 i = 0; i < count; ++i) {
            if (_leaderboard[i] == player) {
                for (uint256 j = i; j + 1 < count; ++j) {
                    _leaderboard[j] = _leaderboard[j + 1];
                }
                --count;
                delete _leaderboard[count];
                break;
            }
        }

        uint32 best = _players[player].bestScore;
        uint256 position;
        // Skip equal scores: whoever achieved that score earlier keeps priority.
        while (position < count && _players[_leaderboard[position]].bestScore >= best) {
            ++position;
        }

        if (position < LEADERBOARD_SIZE) {
            uint256 newCount = count < LEADERBOARD_SIZE ? count + 1 : count;
            for (uint256 i = newCount - 1; i > position; --i) {
                _leaderboard[i] = _leaderboard[i - 1];
            }
            _leaderboard[position] = player;
            count = newCount;
        }
        _leaderboardCount = uint8(count);
    }
}
