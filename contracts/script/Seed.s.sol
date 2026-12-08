// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script, console} from "forge-std/Script.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {MatchingRound} from "../src/MatchingRound.sol";

/// @notice A 10-minute quadratic funding round with a 3 ETH pool, and demo campaigns on anvil, one
///         for each part of the milestone flow (all of them take part in the round):
///         - in progress, with the vote on milestone 2 open;
///         - still funding, with its goal set in USD;
///         - in progress, with both backers voting "no", so it gets cancelled when the vote ends;
///         - a 2-minute campaign that will fail to reach its goal.
/// @dev Run after Deploy.s.sol: forge script script/Seed.s.sol --rpc-url anvil --broadcast --private-key $ANVIL_KEY
///      The factory address is read from broadcast/Deploy.s.sol/<chainId>/run-latest.json
///      or from the FACTORY environment variable. Votes stay open for the factory's voting period
///      (2 minutes on anvil), so seed right before the demo.
contract Seed is Script {
    string internal constant ANVIL_MNEMONIC = "test test test test test test test test test test test junk";

    // Quadratic funding round: open for 10 minutes, then 30 minutes to claim the matching.
    uint256 internal constant ROUND_DURATION = 10 minutes;
    uint256 internal constant CLAIM_PERIOD = 30 minutes;
    uint256 internal constant MATCHING_POOL = 3 ether;

    // Campaign images, uploaded to IPFS via Pinata. The contract stores only `ipfs://<CID>`;
    // the CID is the content hash, so the image cannot be replaced without changing the link.
    string internal constant IMG_LIBRARY = "ipfs://bafkreiadyf64xjv2cenjh3ygqe674722ttirzic22gpqdiv3sn53ike5u4";
    string internal constant IMG_GARDEN = "ipfs://bafkreifkl6nc2zlb7cykw2iydfk7rbn2fvloanwslydjoirrtovp3bv7ri";
    string internal constant IMG_CONCERT = "ipfs://bafkreif3iodpjqcg6nkgtfujv5ag756gjvhue4tflvruvyxc7xmgers6ne";
    string internal constant IMG_FESTIVAL = "ipfs://bafkreifepntllhbtyrffheyrx4arrojkcsa6beso3t4jkvl7qxacd3phue";
    // Milestone proofs (photos of the finished milestone), also on IPFS.
    string internal constant PROOF_LIBRARY = "ipfs://bafkreidduirke4dltgpwzp75xyufh7tlwn3qaubhebj4dpaa6ecaqyrwui";
    string internal constant PROOF_FESTIVAL = "ipfs://bafkreieaxngkswh7bis5hqcns6w45aqtdhrb3gq3xdfkjtyrisaa2o63zm";

    uint256 internal backer1;
    uint256 internal backer2;

    function run() external {
        require(block.chainid == 31337, "Seed.s.sol only runs on anvil (31337)");

        CampaignFactory factory = CampaignFactory(_factoryAddress());
        backer1 = vm.deriveKey(ANVIL_MNEMONIC, 1);
        backer2 = vm.deriveKey(ANVIL_MNEMONIC, 2);

        // Account 0 (the --private-key key) owns the factory: it starts a quadratic funding round and
        // sponsors it. It is also the creator of all campaigns, which join the round.
        vm.startBroadcast();
        MatchingRound round = MatchingRound(factory.startRound(ROUND_DURATION, CLAIM_PERIOD));
        round.fund{value: MATCHING_POOL}();
        Campaign library_ = Campaign(
            payable(factory.createCampaign(
                    unicode"Bibliotecă pentru școala din sat",
                    unicode"Cărți noi și rafturi pentru școala generală din Valea Mare. Banii se eliberează pe etape, după votul donatorilor.",
                    IMG_LIBRARY,
                    1 ether,
                    7 days,
                    _three(unicode"Rafturi și mobilier", 3000, unicode"Cărți noi", 5000, "Inaugurare", 2000)
                ))
        );
        // Goal in USD: 15 000 USD, converted to ETH at creation with the price feed (5 ETH at 3000 USD).
        Campaign garden = Campaign(
            payable(factory.createCampaignUsd(
                    unicode"Grădină comunitară în cartier",
                    unicode"Straturi înălțate, unelte și un sistem de irigare pentru grădina din spatele blocului. Ținta e stabilită în dolari.",
                    IMG_GARDEN,
                    1_500_000, // USD cents
                    30 days,
                    _three(unicode"Straturi înălțate", 4000, "Unelte", 3000, "Sistem de irigare", 3000)
                ))
        );
        Campaign festival = Campaign(
            payable(factory.createCampaign(
                    unicode"Festival de film în aer liber",
                    unicode"Proiecții gratuite în parc. Donatorii nu sunt mulțumiți de prima etapă și votează „nu”.",
                    IMG_FESTIVAL,
                    1 ether,
                    7 days,
                    _two(unicode"Echipament de proiecție", 4000, unicode"Licențe pentru filme", 6000)
                ))
        );
        Campaign concert = Campaign(
            payable(factory.createCampaign(
                    "Concert caritabil",
                    unicode"Campanie de 2 minute, făcută să eșueze: după termen, donatorii își cer banii înapoi.",
                    IMG_CONCERT,
                    3 ether,
                    2 minutes,
                    _one(unicode"Organizarea concertului")
                ))
        );
        vm.stopBroadcast();

        _donate(backer1, library_, 0.6 ether);
        _donate(backer2, library_, 0.5 ether);
        // The garden has one large backer and several small ones: under the quadratic formula it
        // gets more matching than the library, whose 1.1 ETH comes from just two backers.
        _donate(backer1, garden, 1 ether);
        for (uint256 i = 3; i <= 6; i++) {
            _donate(vm.deriveKey(ANVIL_MNEMONIC, uint32(i)), garden, 0.25 ether);
        }
        _donate(backer1, festival, 0.7 ether);
        _donate(backer2, festival, 0.4 ether);
        _donate(backer1, concert, 0.5 ether);
        _donate(backer2, concert, 0.3 ether);

        // The creator takes the advance (milestone 1) and asks for the vote on milestone 2.
        vm.startBroadcast();
        library_.claimMilestone();
        library_.requestMilestoneVote(PROOF_LIBRARY);
        festival.claimMilestone();
        festival.requestMilestoneVote(PROOF_FESTIVAL);
        vm.stopBroadcast();

        _vote(backer1, festival, false);
        _vote(backer2, festival, false);

        console.log("Factory:          ", address(factory));
        console.log("Matching round:   ", address(round));
        console.log("Vote open:        ", address(library_));
        console.log("Funding:          ", address(garden));
        console.log("Vote rejected:    ", address(festival));
        console.log("Fails in 2 min:   ", address(concert));
    }

    function _donate(uint256 privateKey, Campaign campaign, uint256 amount) internal {
        vm.startBroadcast(privateKey);
        campaign.contribute{value: amount}();
        vm.stopBroadcast();
    }

    function _vote(uint256 privateKey, Campaign campaign, bool approve) internal {
        vm.startBroadcast(privateKey);
        campaign.vote(approve);
        vm.stopBroadcast();
    }

    function _one(string memory title) internal pure returns (Campaign.MilestoneInput[] memory list) {
        list = new Campaign.MilestoneInput[](1);
        list[0] = Campaign.MilestoneInput(title, 10_000);
    }

    function _two(string memory a, uint16 aBps, string memory b, uint16 bBps)
        internal
        pure
        returns (Campaign.MilestoneInput[] memory list)
    {
        list = new Campaign.MilestoneInput[](2);
        list[0] = Campaign.MilestoneInput(a, aBps);
        list[1] = Campaign.MilestoneInput(b, bBps);
    }

    function _three(string memory a, uint16 aBps, string memory b, uint16 bBps, string memory c, uint16 cBps)
        internal
        pure
        returns (Campaign.MilestoneInput[] memory list)
    {
        list = new Campaign.MilestoneInput[](3);
        list[0] = Campaign.MilestoneInput(a, aBps);
        list[1] = Campaign.MilestoneInput(b, bBps);
        list[2] = Campaign.MilestoneInput(c, cBps);
    }

    function _factoryAddress() internal view returns (address) {
        address fromEnv = vm.envOr("FACTORY", address(0));
        if (fromEnv != address(0)) return fromEnv;

        string memory path = string.concat(
            vm.projectRoot(), "/broadcast/Deploy.s.sol/", vm.toString(block.chainid), "/run-latest.json"
        );
        string memory json = vm.readFile(path);
        // On anvil the deployment also creates the price feed mock, so look the factory up by name.
        for (uint256 i = 0; i < 4; i++) {
            string memory key = string.concat(".transactions[", vm.toString(i), "]");
            if (!vm.keyExistsJson(json, key)) break;
            if (keccak256(bytes(vm.parseJsonString(json, string.concat(key, ".contractName")))) == keccak256("CampaignFactory")) {
                return vm.parseJsonAddress(json, string.concat(key, ".contractAddress"));
            }
        }
        revert("CampaignFactory not found in run-latest.json; set FACTORY");
    }
}
