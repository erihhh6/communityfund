// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Script, console} from "forge-std/Script.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";

/// @notice Demo campaigns on anvil: one with its goal met, one active, and a 2-minute one that will fail.
/// @dev Run after Deploy.s.sol: forge script script/Seed.s.sol --rpc-url anvil --broadcast --private-key $ANVIL_KEY
///      The factory address is read from broadcast/Deploy.s.sol/<chainId>/run-latest.json
///      or from the FACTORY environment variable.
contract Seed is Script {
    string internal constant ANVIL_MNEMONIC = "test test test test test test test test test test test junk";

    // Campaign images, uploaded to IPFS via Pinata. The contract stores only `ipfs://<CID>`;
    // the CID is the content hash, so the image cannot be replaced without changing the link.
    string internal constant IMG_LIBRARY = "ipfs://bafkreiadyf64xjv2cenjh3ygqe674722ttirzic22gpqdiv3sn53ike5u4";
    string internal constant IMG_GARDEN = "ipfs://bafkreifkl6nc2zlb7cykw2iydfk7rbn2fvloanwslydjoirrtovp3bv7ri";
    string internal constant IMG_CONCERT = "ipfs://bafkreif3iodpjqcg6nkgtfujv5ag756gjvhue4tflvruvyxc7xmgers6ne";

    function run() external {
        require(block.chainid == 31337, "Seed.s.sol only runs on anvil (31337)");

        CampaignFactory factory = CampaignFactory(_factoryAddress());
        uint256 backer1 = vm.deriveKey(ANVIL_MNEMONIC, 1);
        uint256 backer2 = vm.deriveKey(ANVIL_MNEMONIC, 2);

        // Account 0 (the --private-key key) is the creator of all campaigns.
        vm.startBroadcast();
        address funded = factory.createCampaign(
            unicode"Bibliotecă pentru școala din sat",
            unicode"Cărți noi și rafturi pentru școala generală din Valea Mare. Ținta a fost deja atinsă.",
            IMG_LIBRARY,
            1 ether,
            7 days
        );
        address active = factory.createCampaign(
            unicode"Grădină comunitară în cartier",
            unicode"Straturi înălțate, unelte și un sistem de irigare pentru grădina din spatele blocului.",
            IMG_GARDEN,
            5 ether,
            30 days
        );
        address failing = factory.createCampaign(
            "Concert caritabil",
            unicode"Campanie de 2 minute, făcută să eșueze: după termen, donatorii își cer banii înapoi.",
            IMG_CONCERT,
            3 ether,
            2 minutes
        );
        vm.stopBroadcast();

        _donate(backer1, funded, 0.6 ether);
        _donate(backer2, funded, 0.5 ether);
        _donate(backer1, active, 1 ether);
        _donate(backer1, failing, 0.5 ether);
        _donate(backer2, failing, 0.3 ether);

        console.log("Factory:          ", address(factory));
        console.log("Goal reached:     ", funded);
        console.log("Active:           ", active);
        console.log("Fails in 2 min:   ", failing);
    }

    function _donate(uint256 privateKey, address campaign, uint256 amount) internal {
        vm.startBroadcast(privateKey);
        Campaign(payable(campaign)).contribute{value: amount}();
        vm.stopBroadcast();
    }

    function _factoryAddress() internal view returns (address) {
        address fromEnv = vm.envOr("FACTORY", address(0));
        if (fromEnv != address(0)) return fromEnv;

        string memory path = string.concat(
            vm.projectRoot(), "/broadcast/Deploy.s.sol/", vm.toString(block.chainid), "/run-latest.json"
        );
        return vm.parseJsonAddress(vm.readFile(path), ".transactions[0].contractAddress");
    }
}
