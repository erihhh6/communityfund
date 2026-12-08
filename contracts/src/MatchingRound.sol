// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Campaign} from "./Campaign.sol";
import {IMatchingRound} from "./interfaces/IMatchingRound.sol";
import {CrowdfundMath} from "./libraries/CrowdfundMath.sol";

/// @title MatchingRound
/// @notice A quadratic funding round. Sponsors put ETH in a matching pool; when the round ends, the
///         pool is split between the campaigns created during the round in proportion to their
///         quadratic score (Σ √c_i)² − Σ c_i. A campaign backed by many small donors gets far more
///         than one backed by a single large donor with the same total.
/// @dev Created by CampaignFactory.startRound. The score is updated incrementally on every
///      contribution, with no loops. Only campaigns that reach their goal (and are not cancelled)
///      can claim their share; the rest goes back to the owner after `claimDeadline`.
contract MatchingRound is IMatchingRound, Ownable, ReentrancyGuard {
    struct Project {
        bool registered;
        bool claimed;
        uint256 sumSqrt; // Σ √c_i, over the total c_i given by each backer
        uint256 sumContrib; // Σ c_i
        uint256 score; // quadratic score, (Σ √c_i)² − Σ c_i
    }

    address public immutable factory;
    uint256 public immutable startTime;
    /// @notice Contributions and sponsorships are accepted until this time.
    uint256 public immutable endTime;
    /// @notice Campaigns can claim their matching until this time; afterwards the owner reclaims the rest.
    uint256 public immutable claimDeadline;

    /// @notice Total ETH given by sponsors.
    uint256 public pool;
    /// @notice Sum of the scores of all projects.
    uint256 public totalScore;

    mapping(address campaign => Project) public projects;
    mapping(address campaign => mapping(address backer => uint256)) public contributionOf;
    address[] private _projectList;

    event Funded(address indexed sponsor, uint256 amount, uint256 pool);
    event ProjectRegistered(address indexed campaign);
    event ContributionRecorded(address indexed campaign, address indexed backer, uint256 amount, uint256 score);
    event MatchingClaimed(address indexed campaign, uint256 amount);
    event MatchingReturned(address indexed campaign, uint256 amount);
    event LeftoverReclaimed(address indexed to, uint256 amount);

    error NotFactory();
    error NotProject(address account);
    error RoundClosed();
    error RoundNotEnded();
    error ClaimPeriodOver();
    error ClaimPeriodNotOver();
    error AlreadyClaimed();
    error NotEligible();
    error NothingToClaim();
    error ZeroAmount();
    error TransferFailed();

    modifier onlyFactory() {
        if (msg.sender != factory) revert NotFactory();
        _;
    }

    modifier onlyProject() {
        if (!projects[msg.sender].registered) revert NotProject(msg.sender);
        _;
    }

    /// @param owner_ Who can reclaim the leftover (the factory's owner).
    /// @param duration How long the round accepts contributions and sponsorships, in seconds.
    /// @param claimPeriod How long, after the round ends, campaigns have to claim their matching.
    constructor(address owner_, uint256 duration, uint256 claimPeriod) Ownable(owner_) {
        factory = msg.sender;
        startTime = block.timestamp;
        endTime = block.timestamp + duration;
        claimDeadline = block.timestamp + duration + claimPeriod;
    }

    // ------------------------------------------------------------------ sponsors

    /// @notice Add ETH to the matching pool. Anyone can sponsor, until the round ends.
    function fund() external payable {
        if (!isOpen()) revert RoundClosed();
        if (msg.value == 0) revert ZeroAmount();
        pool += msg.value;
        emit Funded(msg.sender, msg.value, pool);
    }

    // ------------------------------------------------------------------ factory and campaigns

    /// @notice Add a campaign created during the round. Called by the factory.
    function register(address campaign) external onlyFactory {
        if (!isOpen()) revert RoundClosed();
        projects[campaign].registered = true;
        _projectList.push(campaign);
        emit ProjectRegistered(campaign);
    }

    /// @inheritdoc IMatchingRound
    /// @dev Called by the campaign on every contribution. After the round ends it does nothing: the
    ///      donation still goes to the campaign, it just no longer counts for matching.
    function recordContribution(address backer, uint256 amount) external onlyProject {
        if (!isOpen()) return;

        Project storage p = projects[msg.sender];
        uint256 oldTotal = contributionOf[msg.sender][backer];
        uint256 newTotal = oldTotal + amount;
        contributionOf[msg.sender][backer] = newTotal;

        // `registered`, the field used for access control, is not changed here; ContributionRecorded
        // below records the update.
        // forge-lint: disable-next-line(missing-events-access-control)
        p.sumSqrt = p.sumSqrt + Math.sqrt(newTotal) - Math.sqrt(oldTotal);
        p.sumContrib += amount;
        uint256 newScore = CrowdfundMath.quadraticScore(p.sumSqrt, p.sumContrib);
        totalScore = totalScore - p.score + newScore;
        p.score = newScore;

        // No external call happens here: the linter counts the internal call to the public view
        // `isOpen` as one.
        // forge-lint: disable-next-line(reentrancy-events)
        emit ContributionRecorded(msg.sender, backer, amount, newScore);
    }

    /// @notice Pay a campaign its share of the pool. Anyone can call it: the money always goes to
    ///         the campaign. Allowed after the round ends and until `claimDeadline`, once, and only
    ///         if the campaign reached its goal and was not cancelled.
    function claimMatching(address campaign) external nonReentrant {
        Project storage p = projects[campaign];
        if (!p.registered) revert NotProject(campaign);
        if (isOpen()) revert RoundNotEnded();
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp > claimDeadline) revert ClaimPeriodOver();
        if (p.claimed) revert AlreadyClaimed();

        Campaign c = Campaign(payable(campaign));
        if (c.raised() < c.goal() || c.state() == Campaign.State.Cancelled) revert NotEligible();
        uint256 amount = matchingOf(campaign);
        if (amount == 0) revert NothingToClaim();

        p.claimed = true;
        // The earlier external calls are views on a campaign created by our own factory.
        // forge-lint: disable-next-line(reentrancy-events)
        emit MatchingClaimed(campaign, amount);
        // The destination is a campaign registered by our factory, and it holds the funds for its backers.
        // forge-lint: disable-next-line(arbitrary-send-eth)
        c.receiveMatching{value: amount}();
    }

    /// @inheritdoc IMatchingRound
    function returnMatching() external payable onlyProject {
        emit MatchingReturned(msg.sender, msg.value);
    }

    /// @notice After `claimDeadline`, the owner takes back what was not claimed: the shares of
    ///         campaigns that failed, were cancelled or did not claim in time, plus returned matching.
    function reclaimLeftover() external nonReentrant onlyOwner {
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp <= claimDeadline) revert ClaimPeriodNotOver();
        uint256 amount = address(this).balance;
        if (amount == 0) revert NothingToClaim();
        emit LeftoverReclaimed(msg.sender, amount);
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    // ------------------------------------------------------------------ views

    /// @notice Whether the round still accepts contributions and sponsorships.
    function isOpen() public view returns (bool) {
        // forge-lint: disable-next-line(block-timestamp)
        return block.timestamp < endTime;
    }

    /// @notice A campaign's share of the pool at the current scores: pool × score / totalScore.
    ///         Final once the round has ended.
    function matchingOf(address campaign) public view returns (uint256) {
        if (totalScore == 0) return 0;
        return Math.mulDiv(pool, projects[campaign].score, totalScore);
    }

    /// @notice What `campaign`'s matching would be if `backer` contributed `amount` more now.
    ///         Lets the app show "your donation adds ~X ETH of matching" before donating.
    function estimateMatching(address campaign, address backer, uint256 amount) external view returns (uint256) {
        Project storage p = projects[campaign];
        if (!p.registered || !isOpen() || amount == 0) return matchingOf(campaign);

        uint256 oldTotal = contributionOf[campaign][backer];
        uint256 sumSqrt = p.sumSqrt + Math.sqrt(oldTotal + amount) - Math.sqrt(oldTotal);
        uint256 score = CrowdfundMath.quadraticScore(sumSqrt, p.sumContrib + amount);
        uint256 total = totalScore - p.score + score;
        return total == 0 ? 0 : Math.mulDiv(pool, score, total);
    }

    /// @notice Campaigns registered in this round, in creation order.
    function getProjects() external view returns (address[] memory) {
        return _projectList;
    }
}
