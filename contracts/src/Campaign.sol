// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ISupporterNFT} from "./interfaces/ISupporterNFT.sol";
import {CrowdfundMath} from "./libraries/CrowdfundMath.sol";

/// @title Campaign
/// @notice O campanie de crowdfunding. Primește donații până la termen. Dacă ținta e atinsă,
///         creatorul retrage banii; altfel, fiecare donator își cere singur banii înapoi
///         (withdrawal pattern).
contract Campaign is ReentrancyGuard {
    enum State {
        Active,
        Successful,
        Failed
    }

    struct Summary {
        address creator;
        string title;
        string description;
        string imageURI;
        uint256 goal;
        uint256 raised;
        uint256 deadline;
        uint256 backersCount;
        bool withdrawn;
        State state;
    }

    address public immutable creator;
    address public immutable factory;
    ISupporterNFT public immutable nft;
    uint256 public immutable goal;
    uint256 public immutable deadline;

    string public title;
    string public description;
    string public imageURI;

    uint256 public raised;
    uint256 public backersCount;
    bool public withdrawn;

    mapping(address => uint256) public contributions;

    event Contributed(address indexed backer, uint256 amount, uint256 totalRaised);
    event Withdrawn(address indexed creator, uint256 amount);
    event Refunded(address indexed backer, uint256 amount);

    error NotCreator();
    error WrongState(State expected, State actual);
    error ZeroAmount();
    error GoalNotReached();
    error AlreadyWithdrawn();
    error NothingToRefund();
    error TransferFailed();

    modifier onlyCreator() {
        if (msg.sender != creator) revert NotCreator();
        _;
    }

    modifier inState(State expected) {
        State actual = state();
        if (actual != expected) revert WrongState(expected, actual);
        _;
    }

    /// @dev Apelat de CampaignFactory, care validează parametrii. `factory` devine `msg.sender`.
    ///      `creator_` e `msg.sender`-ul din factory, deci nu poate fi adresa zero.
    // forge-lint: disable-next-item(missing-zero-check)
    constructor(
        address creator_,
        ISupporterNFT nft_,
        string memory title_,
        string memory description_,
        string memory imageURI_,
        uint256 goal_,
        uint256 deadline_
    ) {
        creator = creator_;
        factory = msg.sender;
        nft = nft_;
        title = title_;
        description = description_;
        imageURI = imageURI_;
        goal = goal_;
        deadline = deadline_;
    }

    /// @notice Donează ETH campaniei. La prima donație primești un NFT Supporter.
    function contribute() external payable inState(State.Active) {
        _contribute(msg.sender, msg.value);
    }

    /// @notice ETH trimis direct la adresa campaniei contează ca donație.
    receive() external payable inState(State.Active) {
        _contribute(msg.sender, msg.value);
    }

    /// @notice Creatorul retrage tot ETH-ul strâns. Permis oricând ținta e atinsă, o singură dată.
    function withdraw() external nonReentrant onlyCreator {
        if (withdrawn) revert AlreadyWithdrawn();
        if (raised < goal) revert GoalNotReached();

        withdrawn = true;
        uint256 amount = address(this).balance;
        emit Withdrawn(creator, amount);

        _send(creator, amount);
    }

    /// @notice Dacă campania a eșuat, donatorul își recuperează toată contribuția.
    function refund() external nonReentrant inState(State.Failed) {
        uint256 amount = contributions[msg.sender];
        if (amount == 0) revert NothingToRefund();

        contributions[msg.sender] = 0;
        emit Refunded(msg.sender, amount);

        _send(msg.sender, amount);
    }

    /// @notice Starea curentă, calculată din timp, suma strânsă și retragere.
    /// @dev Un validator poate muta `block.timestamp` cu câteva secunde; irelevant la durate de minimum 1 minut.
    // forge-lint: disable-next-item(block-timestamp)
    function state() public view returns (State) {
        if (block.timestamp < deadline && !withdrawn) return State.Active;
        if (block.timestamp >= deadline && raised < goal) return State.Failed;
        return State.Successful;
    }

    /// @notice Procentul strâns din țintă. Poate depăși 100.
    function progressPercent() external view returns (uint256) {
        return CrowdfundMath.percent(raised, goal);
    }

    /// @notice Secundele rămase până la termen, 0 după expirare.
    function timeLeft() external view returns (uint256) {
        return CrowdfundMath.timeLeft(deadline, block.timestamp);
    }

    /// @notice Toate datele campaniei într-un singur apel, pentru frontend.
    function getSummary() external view returns (Summary memory) {
        return Summary({
            creator: creator,
            title: title,
            description: description,
            imageURI: imageURI,
            goal: goal,
            raised: raised,
            deadline: deadline,
            backersCount: backersCount,
            withdrawn: withdrawn,
            state: state()
        });
    }

    /// @dev Logica comună pentru `contribute` și `receive`.
    function _contribute(address backer, uint256 amount) internal {
        if (amount == 0) revert ZeroAmount();

        bool firstContribution = contributions[backer] == 0;
        contributions[backer] += amount;
        raised += amount;
        if (firstContribution) backersCount++;
        emit Contributed(backer, amount, raised);

        // Apelul extern vine ultimul (Checks-Effects-Interactions). ID-ul token-ului nu ne trebuie aici.
        // forge-lint: disable-next-line(unused-return)
        if (firstContribution) nft.mint(backer);
    }

    /// @dev Singurul loc din care pleacă ETH. `call`, nu `transfer`/`send` (deprecate din 0.8.31).
    ///      Destinatarul e doar creatorul (`withdraw`) sau un donator cu contribuție (`refund`).
    function _send(address to, uint256 amount) private {
        // forge-lint: disable-next-line(arbitrary-send-eth)
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
