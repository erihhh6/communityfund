// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ISupporterNFT} from "./interfaces/ISupporterNFT.sol";
import {IMatchingRound} from "./interfaces/IMatchingRound.sol";
import {CrowdfundMath} from "./libraries/CrowdfundMath.sol";

/// @title Campaign
/// @notice A crowdfunding campaign whose funds are released in milestones. Contributions are
///         accepted until the deadline. Once the goal is met, the creator claims the first
///         tranche as an advance; every later tranche needs a proof (usually on IPFS) and a vote
///         of the backers, weighted by the amount each contributed. If the vote is rejected or
///         the creator stops acting in time, the campaign is cancelled and every backer claims
///         their share of the remaining funds (withdrawal pattern). If the goal is not met,
///         backers get their full contribution back. A campaign created during a quadratic funding
///         round reports every contribution to the round and can receive matching from it, which
///         is added to the funds the tranches are paid from.
contract Campaign is ReentrancyGuard {
    enum State {
        Funding,
        InProgress,
        Completed,
        Failed,
        Cancelled
    }

    /// @notice Constructor parameters, grouped to keep the stack small.
    struct Config {
        address creator;
        ISupporterNFT nft;
        string title;
        string description;
        string imageURI;
        uint256 goal;
        uint256 goalUsd;
        uint256 deadline;
        uint256 votingPeriod;
        uint256 milestoneTimeout;
        IMatchingRound round;
    }

    /// @notice A milestone as given at creation: its title and its share of the funds, in basis points.
    struct MilestoneInput {
        string title;
        uint16 bps;
    }

    struct Milestone {
        string title;
        uint16 bps;
        string proofURI;
        uint256 voteEnd;
        uint256 yesWeight;
        uint256 noWeight;
        uint256 released;
    }

    struct Summary {
        address creator;
        string title;
        string description;
        string imageURI;
        uint256 goal;
        uint256 goalUsd;
        uint256 raised;
        uint256 matching;
        uint256 deadline;
        uint256 backersCount;
        uint256 milestoneCount;
        uint256 claimedCount;
        uint256 released;
        uint256 nextDeadline;
        State state;
        address round;
    }

    uint256 public constant MAX_MILESTONES = 5;

    address public immutable creator;
    address public immutable factory;
    ISupporterNFT public immutable nft;
    uint256 public immutable goal;
    /// @notice Goal in USD cents, as entered by the creator; 0 if the goal was set in ETH. For display
    ///         only: it was converted to `goal` (wei) once, at creation, so the state rules never
    ///         depend on later ETH prices.
    uint256 public immutable goalUsd;
    uint256 public immutable deadline;
    uint256 public immutable votingPeriod;
    uint256 public immutable milestoneTimeout;
    /// @notice The quadratic funding round the campaign takes part in; address(0) if none.
    IMatchingRound public immutable round;

    string public title;
    string public description;
    string public imageURI;

    uint256 public raised;
    uint256 public backersCount;

    /// @notice How many tranches the creator has claimed; also the index of the current milestone.
    uint256 public claimedCount;
    /// @notice Total ETH paid out to the creator so far.
    uint256 public released;
    /// @notice When the last tranche was claimed; starts the timeout for the next vote request.
    uint256 public lastClaimAt;
    /// @notice Matching received from the round; part of `totalFunds`.
    uint256 public matchingFunds;
    /// @notice Whether the unused matching was sent back to the round after a cancellation.
    bool public matchingReturned;

    Milestone[] private _milestones;

    mapping(address => uint256) public contributions;
    mapping(uint256 milestone => mapping(address backer => bool)) public hasVoted;

    event Contributed(address indexed backer, uint256 amount, uint256 totalRaised);
    event MilestoneReleased(uint256 indexed index, uint256 amount);
    event MilestoneVoteRequested(uint256 indexed index, string proofURI, uint256 voteEnd);
    event Voted(address indexed backer, uint256 indexed index, bool approve, uint256 weight);
    event Refunded(address indexed backer, uint256 amount);
    event MatchingReceived(uint256 amount);
    event MatchingReturned(uint256 amount);

    error NotCreator();
    error WrongState(State expected, State actual);
    error NotRefundable(State actual);
    error InvalidMilestones();
    error ZeroAmount();
    error GoalNotReached();
    error PreviousMilestoneNotClaimed();
    error VoteAlreadyRequested();
    error VoteNotRequested();
    error VoteStillOpen();
    error NoVoteOpen();
    error EmptyProof();
    error NotBacker();
    error AlreadyVoted();
    error NothingToRefund();
    error TransferFailed();
    error NotRound();
    error NothingToReturn();

    modifier onlyCreator() {
        if (msg.sender != creator) revert NotCreator();
        _;
    }

    modifier inState(State expected) {
        State actual = state();
        if (actual != expected) revert WrongState(expected, actual);
        _;
    }

    /// @dev Called by CampaignFactory, which validates the other parameters. `factory` is set to `msg.sender`.
    ///      `cfg.creator` is the factory's `msg.sender`, so it cannot be the zero address.
    ///      Milestones are validated here: 1 to MAX_MILESTONES, non-empty titles, positive shares adding up to 100%.
    constructor(Config memory cfg, MilestoneInput[] memory milestones) {
        uint256 count = milestones.length;
        if (count == 0 || count > MAX_MILESTONES) revert InvalidMilestones();

        uint256 totalBps = 0;
        bool emptyEntry = false;
        for (uint256 i = 0; i < count; i++) {
            MilestoneInput memory input = milestones[i];
            emptyEntry = emptyEntry || input.bps == 0 || bytes(input.title).length == 0;
            totalBps += input.bps;

            Milestone storage m = _milestones.push();
            m.title = input.title;
            m.bps = input.bps;
        }
        if (emptyEntry || totalBps != CrowdfundMath.BPS) revert InvalidMilestones();

        creator = cfg.creator;
        factory = msg.sender;
        nft = cfg.nft;
        title = cfg.title;
        description = cfg.description;
        imageURI = cfg.imageURI;
        goal = cfg.goal;
        goalUsd = cfg.goalUsd;
        deadline = cfg.deadline;
        votingPeriod = cfg.votingPeriod;
        milestoneTimeout = cfg.milestoneTimeout;
        round = cfg.round;
    }

    // ------------------------------------------------------------------ backers

    /// @notice Contribute ETH to the campaign. Your first contribution mints you a Supporter NFT.
    function contribute() external payable inState(State.Funding) {
        _contribute(msg.sender, msg.value);
    }

    /// @notice ETH sent directly to the campaign address counts as a contribution.
    receive() external payable inState(State.Funding) {
        _contribute(msg.sender, msg.value);
    }

    /// @notice Vote on the milestone currently under review. The vote weighs as much as your contribution.
    /// @dev Contributions are frozen once funding closes, so voting power cannot be bought during a vote.
    // forge-lint: disable-next-item(block-timestamp)
    function vote(bool approve) external {
        uint256 index = claimedCount;
        if (index == 0 || index == _milestones.length) revert NoVoteOpen();
        Milestone storage m = _milestones[index];
        if (m.voteEnd == 0 || block.timestamp >= m.voteEnd) revert NoVoteOpen();

        uint256 weight = contributions[msg.sender];
        if (weight == 0) revert NotBacker();
        if (hasVoted[index][msg.sender]) revert AlreadyVoted();

        hasVoted[index][msg.sender] = true;
        if (approve) {
            m.yesWeight += weight;
        } else {
            m.noWeight += weight;
        }
        emit Voted(msg.sender, index, approve, weight);
    }

    /// @notice Get your money back: all of it if the goal was not met, or your share of what is left
    ///         if the campaign was cancelled.
    function refund() external nonReentrant {
        State s = state();
        if (s != State.Failed && s != State.Cancelled) revert NotRefundable(s);
        uint256 amount = refundableOf(msg.sender);
        if (amount == 0) revert NothingToRefund();

        contributions[msg.sender] = 0;
        // No external call happens before this event: the linter counts the internal call to the
        // public view `refundableOf` as one.
        // forge-lint: disable-next-line(reentrancy-events)
        emit Refunded(msg.sender, amount);

        _send(msg.sender, amount);
    }

    // ------------------------------------------------------------------ creator

    /// @notice Claim the next tranche. The first one only needs the goal to be met; each later one
    ///         needs its vote to be over and not rejected. Claiming the first tranche closes funding.
    // forge-lint: disable-next-item(block-timestamp)
    function claimMilestone() external nonReentrant onlyCreator {
        uint256 index = claimedCount;
        State s = state();
        if (index == 0) {
            if (raised < goal) revert GoalNotReached();
            if (s == State.Cancelled) revert WrongState(State.InProgress, s);
        } else {
            if (s != State.InProgress) revert WrongState(State.InProgress, s);
            Milestone storage pending = _milestones[index];
            if (pending.voteEnd == 0) revert VoteNotRequested();
            if (block.timestamp < pending.voteEnd) revert VoteStillOpen();
        }

        uint256 amount = _trancheAmount(index);
        _milestones[index].released = amount;
        claimedCount = index + 1;
        released += amount;
        lastClaimAt = block.timestamp;
        // No external call happens before this event: the linter counts the internal call to the
        // public view `totalFunds` (inside `_trancheAmount`) as one.
        // forge-lint: disable-next-line(reentrancy-events)
        emit MilestoneReleased(index, amount);

        _send(creator, amount);
    }

    /// @notice Publish the proof for the next milestone and open the backers' vote on it.
    /// @param proofURI Where the proof lives, usually `ipfs://<CID>`.
    function requestMilestoneVote(string calldata proofURI) external onlyCreator inState(State.InProgress) {
        uint256 index = claimedCount;
        if (index == 0) revert PreviousMilestoneNotClaimed();
        Milestone storage m = _milestones[index];
        if (m.voteEnd != 0) revert VoteAlreadyRequested();
        if (bytes(proofURI).length == 0) revert EmptyProof();

        m.proofURI = proofURI;
        m.voteEnd = block.timestamp + votingPeriod;
        emit MilestoneVoteRequested(index, proofURI, m.voteEnd);
    }

    // ------------------------------------------------------------------ views

    /// @notice Current state, derived lazily from time, funds, claims and votes; no transaction finalizes it.
    /// @dev A validator can shift `block.timestamp` by a few seconds; irrelevant with minute-long periods.
    // forge-lint: disable-next-item(block-timestamp)
    function state() public view returns (State) {
        uint256 index = claimedCount;
        if (index == _milestones.length) return State.Completed;

        if (index == 0) {
            if (block.timestamp < deadline) return State.Funding;
            if (raised < goal) return State.Failed;
        } else {
            Milestone storage m = _milestones[index];
            if (m.voteEnd != 0 && block.timestamp >= m.voteEnd && m.noWeight > m.yesWeight) {
                return State.Cancelled;
            }
        }

        uint256 limit = _actionDeadline();
        if (limit != 0 && block.timestamp >= limit) return State.Cancelled;
        return State.InProgress;
    }

    /// @notice Funds the tranches are computed from: the contributions plus the matching received
    ///         from the round.
    function totalFunds() public view returns (uint256) {
        return raised + matchingFunds;
    }

    /// @notice How much `backer` would get from `refund()` right now (0 if refunds are not open).
    function refundableOf(address backer) public view returns (uint256) {
        State s = state();
        uint256 contributed = contributions[backer];
        if (s == State.Failed) return contributed;
        if (s != State.Cancelled) return 0;
        uint256 total = totalFunds();
        return Math.mulDiv(contributed, total - released, total);
    }

    /// @notice The next time limit that matters: the funding deadline, the end of the open vote, or
    ///         the moment the campaign is cancelled if the creator does not act. 0 if none applies.
    function nextDeadline() public view returns (uint256) {
        State s = state();
        if (s == State.Funding) return deadline;
        if (s != State.InProgress) return 0;
        Milestone storage m = _milestones[claimedCount];
        // forge-lint: disable-next-line(block-timestamp)
        if (m.voteEnd != 0 && block.timestamp < m.voteEnd) return m.voteEnd;
        return _actionDeadline();
    }

    /// @notice All milestones with their proof, vote tally and amount released.
    function getMilestones() external view returns (Milestone[] memory) {
        return _milestones;
    }

    /// @notice Number of milestones.
    function milestoneCount() external view returns (uint256) {
        return _milestones.length;
    }

    /// @notice Percentage of the goal raised. Can exceed 100.
    function progressPercent() external view returns (uint256) {
        return CrowdfundMath.percent(raised, goal);
    }

    /// @notice Seconds left until the funding deadline, 0 once it has passed.
    function timeLeft() external view returns (uint256) {
        return CrowdfundMath.timeLeft(deadline, block.timestamp);
    }

    /// @notice All campaign data in a single call, for the frontend.
    /// @dev Filled field by field: a struct literal with this many fields would not fit on the stack.
    function getSummary() external view returns (Summary memory s) {
        s.creator = creator;
        s.title = title;
        s.description = description;
        s.imageURI = imageURI;
        s.goal = goal;
        s.goalUsd = goalUsd;
        s.raised = raised;
        s.matching = matchingFunds;
        s.deadline = deadline;
        s.backersCount = backersCount;
        s.milestoneCount = _milestones.length;
        s.claimedCount = claimedCount;
        s.released = released;
        s.nextDeadline = nextDeadline();
        s.state = state();
        s.round = address(round);
    }

    // ------------------------------------------------------------------ matching round

    /// @notice Receive this campaign's matching from its round. Only the round can call it.
    ///         The matching joins the funds the tranches are computed from. If every tranche was
    ///         already paid, all milestones were approved, so it goes straight to the creator.
    function receiveMatching() external payable nonReentrant {
        if (msg.sender != address(round)) revert NotRound();
        matchingFunds += msg.value;
        emit MatchingReceived(msg.value);

        if (state() == State.Completed) {
            // MatchingReceived above already records this amount.
            // forge-lint: disable-next-line(missing-events-arithmetic)
            released += msg.value;
            _send(creator, msg.value);
        }
    }

    /// @notice After a cancellation, send the unused part of the matching back to the round (anyone
    ///         can trigger it, once). Backers keep their own share: `refundableOf` is unchanged.
    function returnMatching() external nonReentrant {
        State s = state();
        if (s != State.Cancelled) revert WrongState(State.Cancelled, s);
        if (matchingReturned || matchingFunds == 0) revert NothingToReturn();

        uint256 total = totalFunds();
        uint256 amount = Math.mulDiv(matchingFunds, total - released, total);
        matchingReturned = true;
        // forge-lint: disable-next-line(reentrancy-events)
        emit MatchingReturned(amount);

        round.returnMatching{value: amount}();
    }

    // ------------------------------------------------------------------ internals

    /// @dev Shared logic for `contribute` and `receive`.
    function _contribute(address backer, uint256 amount) internal {
        if (amount == 0) revert ZeroAmount();

        bool firstContribution = contributions[backer] == 0;
        contributions[backer] += amount;
        raised += amount;
        if (firstContribution) backersCount++;
        emit Contributed(backer, amount, raised);

        // The external calls come last (Checks-Effects-Interactions). The token ID is not needed here.
        // forge-lint: disable-next-line(unused-return)
        if (firstContribution) nft.mint(backer);
        if (address(round) != address(0)) round.recordContribution(backer, amount);
    }

    /// @dev Until when the creator must act on the current milestone before the campaign is cancelled:
    ///      claim the first tranche after the deadline, request the next vote after a claim, or claim
    ///      an approved tranche after its vote. 0 while a vote is open or funding is still running.
    function _actionDeadline() internal view returns (uint256) {
        uint256 index = claimedCount;
        if (index == 0) return deadline + milestoneTimeout;
        Milestone storage m = _milestones[index];
        if (m.voteEnd == 0) return lastClaimAt + milestoneTimeout;
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp < m.voteEnd) return 0;
        return m.voteEnd + milestoneTimeout;
    }

    /// @dev The tranche for milestone `index` is its cumulative share of the total funds minus what was
    ///      already released, so the tranches adjust if the total grows later. The last one takes the
    ///      rest, so the tranches add up exactly to the total. At most MAX_MILESTONES iterations.
    function _trancheAmount(uint256 index) internal view returns (uint256) {
        uint256 total = totalFunds();
        if (index + 1 == _milestones.length) return total - released;
        uint256 cumulativeBps = 0;
        for (uint256 i = 0; i <= index; i++) {
            cumulativeBps += _milestones[i].bps;
        }
        return CrowdfundMath.share(total, cumulativeBps) - released;
    }

    /// @dev The only place ETH leaves the contract. Uses `call`, not `transfer`/`send` (deprecated since 0.8.31).
    ///      The recipient is only the creator (`claimMilestone`, `receiveMatching`) or a backer with a
    ///      contribution (`refund`).
    function _send(address to, uint256 amount) private {
        // forge-lint: disable-next-line(arbitrary-send-eth)
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
