#!/usr/bin/env bash
# CommunityFund demo: build and test the contracts, deploy and seed them on anvil, sync the app,
# then show the matching round from the terminal.
#
#   Terminal 1: anvil --state anvil-state.json   (or plain `anvil` for a throwaway chain)
#   Terminal 2: ./demo.sh                        full demo, pausing between steps
#               ./demo.sh setup                  only test + deploy + seed + sync, no pauses
#               ./demo.sh status                 the matching round and the campaigns, as on /round
#               ./demo.sh skip 600               move the chain clock forward (here: past the round)
#               ./demo.sh security               Slither, invariant tests, Echidna (no anvil needed)
#               ./demo.sh mutant                 insert a re-entrancy bug for a moment: every tool catches it
#   Terminal 3: cd frontend && npm run dev       then http://localhost:5180 with MetaMask

set -uo pipefail
cd "$(dirname "$0")"

export PATH="$HOME/.foundry/bin:$PATH"
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

export ETH_RPC_URL=${ETH_RPC_URL:-http://127.0.0.1:8545}
# anvil account 0: deployer, factory owner, sponsor and creator of the demo campaigns.
# A well-known public key, for the local chain only.
ANVIL_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80

STATES=(Funding InProgress Completed Failed Cancelled)

PAUSE=1
step() {
    echo
    echo "=================================================================="
    echo "  $1"
    echo "=================================================================="
    if [ "$PAUSE" = 1 ]; then read -r -p "[Enter to continue]"; fi
}

run() {
    echo
    [ -n "${2:-}" ] && echo "# $2"
    echo "\$ $1"
    eval "$1"
}

require_anvil() {
    local id
    if ! id=$(cast chain-id 2>/dev/null); then
        echo "No node at $ETH_RPC_URL. Start 'anvil --state anvil-state.json' in another terminal."
        exit 1
    fi
    if [ "$id" != "31337" ]; then
        echo "The node at $ETH_RPC_URL has chain id $id; this demo only runs on anvil (31337)."
        exit 1
    fi
}

factory_address() {
    grep -o '"factory": *"0x[0-9a-fA-F]*"' frontend/src/config/deployments/31337.json | grep -o '0x[0-9a-fA-F]*'
}

eth() {
    cast from-wei "$1" | sed -E 's/(\.[0-9]{4})[0-9]*/\1/'
}

status() {
    local factory round now end deadline pool
    factory=$(factory_address)
    round=$(cast call "$factory" "currentRound()(address)")
    now=$(cast block latest --field timestamp)
    echo "Factory:        $factory"
    if [ "$round" = "0x0000000000000000000000000000000000000000" ]; then
        echo "No matching round yet."
    else
        end=$(cast call "$round" "endTime()(uint256)" | cut -d' ' -f1)
        deadline=$(cast call "$round" "claimDeadline()(uint256)" | cut -d' ' -f1)
        pool=$(cast call "$round" "pool()(uint256)" | cut -d' ' -f1)
        echo "Matching round: $round"
        echo "Pool:           $(eth "$pool") ETH"
        if [ "$now" -lt "$end" ]; then
            echo "Phase:          open, $((end - now)) s left (last block time)"
        elif [ "$now" -le "$deadline" ]; then
            echo "Phase:          ended; campaigns can claim for $((deadline - now)) s"
        else
            echo "Phase:          closed; the owner can reclaim the leftover"
        fi
    fi
    echo
    # The title goes last: printf pads by bytes, so diacritics would break the alignment.
    printf "%-11s %12s %12s %14s  %s\n" "State" "Raised" "Goal" "Pool share" "Campaign"
    local campaigns c title state raised goal matching
    campaigns=$(cast call "$factory" "getCampaigns()(address[])" | tr -d '[],')
    for c in $campaigns; do
        title=$(cast call "$c" "title()(string)" | tr -d '"')
        state=$(cast call "$c" "state()(uint8)" --block pending)
        raised=$(cast call "$c" "raised()(uint256)" | cut -d' ' -f1)
        goal=$(cast call "$c" "goal()(uint256)" | cut -d' ' -f1)
        matching="-"
        if [ "$(cast call "$c" "round()(address)")" != "0x0000000000000000000000000000000000000000" ]; then
            matching="$(eth "$(cast call "$(cast call "$c" "round()(address)")" "matchingOf(address)(uint256)" "$c" | cut -d' ' -f1)") ETH"
        fi
        printf "%-11s %8s ETH %8s ETH %14s  %s\n" "${STATES[$state]}" "$(eth "$raised")" "$(eth "$goal")" "$matching" "$title"
    done
}

skip() {
    local seconds=${1:-600}
    run "cast rpc evm_increaseTime $seconds >/dev/null && cast rpc evm_mine >/dev/null" \
        "move the chain clock forward by $seconds s and mine a block"
}

setup() {
    step "1. Contracts: build (with sizes) and tests"
    run '(cd contracts && forge build --sizes 2>&1 | grep -E "Contract|Campaign|MatchingRound|SupporterNFT")' \
        "the factory embeds Campaign and MatchingRound and must stay under the 24 KB limit"
    run '(cd contracts && forge test 2>&1 | tail -1)'

    step "2. Deploy: MockV3Aggregator (3000 USD/ETH), CampaignFactory, SupporterNFT"
    run '(cd contracts && forge script script/Deploy.s.sol --rpc-url $ETH_RPC_URL --broadcast --private-key $ANVIL_KEY 2>&1 | sed -n "/== Logs ==/,/^$/p")'

    step "3. Seed: a 10-minute matching round with a 3 ETH pool and four demo campaigns"
    run '(cd contracts && forge script script/Seed.s.sol --rpc-url $ETH_RPC_URL --broadcast --private-key $ANVIL_KEY 2>&1 | sed -n "/== Logs ==/,/^$/p")'

    step "4. Sync the app: ABIs and the factory address"
    run '(cd frontend && npm run sync --silent)'
}

require_security_tools() {
    export PATH="$HOME/.local/bin:$PATH"
    if [ ! -f ~/venv-security/bin/activate ] || ! command -v echidna >/dev/null; then
        echo "Missing ~/venv-security (Slither) or echidna in ~/.local/bin; see Step 1 of Laborator_10.md."
        exit 1
    fi
    # shellcheck disable=SC1090
    source ~/venv-security/bin/activate
}

# Each tool prints a lot; keep only the results.
sl() { (cd contracts && slither . "$@" 2>&1 | grep -E '^Detector:|result\(s\) found'); }
inv() { (cd contracts && forge test --match-contract CommunityFundInvariant 2>&1 |
    grep -E '^\[(PASS|FAIL)|invariants \(runs|Suite result' | awk '!seen[$0]++'); }
ech() { (cd contracts && echidna . --format text "$@" 2>&1 |
    grep -E '(failed|passing)|^Total calls' | grep -v '^AssertionFailed'); }

security() {
    step "Security 1: static analysis with Slither (reads the code, looks for known patterns)"
    run 'sl' "17 results, all reviewed: see 'Analiza de securitate' in README.md"

    step "Security 2: Foundry invariant tests (random sequences of actions through a handler)"
    run 'inv' "11 rules checked after every call: 256 sequences x 200 calls"

    step "Security 3: Echidna, property mode (the echidna_* functions after every transaction)"
    run 'ech --contract CommunityFundEchidna --config echidna.yaml'

    step "Security 4: Echidna, assertion mode (what each call did, checked right after it)"
    run 'ech --contract CommunityFundAssertEchidna --config echidna-assertion.yaml'
}

# Puts the classic re-entrancy bug in Campaign.refund() for a moment: no nonReentrant, and the
# contribution is cleared only after the ether is sent. The original file is restored on exit.
mutant() {
    local file=contracts/src/Campaign.sol backup
    backup=$(mktemp)
    cp "$file" "$backup"
    # shellcheck disable=SC2064
    trap "cp '$backup' '$file'; rm -f '$backup'; echo; echo 'Campaign.sol restored.'" EXIT
    trap 'exit 130' INT TERM

    sed -i -e 's/function refund() external nonReentrant {/function refund() external {/' \
        -e '/^        contributions\[msg.sender\] = 0;$/d' \
        -e 's/^        _send(msg.sender, amount);$/        _send(msg.sender, amount);\n        contributions[msg.sender] = 0;/' "$file"
    if cmp -s "$file" "$backup"; then
        echo "Could not insert the bug: refund() has changed."
        exit 1
    fi

    step "Mutant: refund() pays first and clears the contribution afterwards, without nonReentrant"
    run "diff $backup $file" "the only change"
    run '(cd contracts && forge build 2>&1 | grep -A2 "reentrancy-eth")' "forge lint sees it"
    run 'sl --detect reentrancy-eth' "Slither sees it"

    step "Mutant: the tests catch the attacker that calls refund() again from receive()"
    run '(cd contracts && forge test --match-test BlocksReentrancy 2>&1 | grep -E "^\[(PASS|FAIL)" | awk "!seen[\$0]++")' "unit test"
    run 'inv' "invariants: the campaign paid more than it promised"
    run 'ech --contract CommunityFundEchidna --config echidna.yaml --test-limit 20000 --shrink-limit 200' "Echidna (shortening the failing sequence less, to save time)"
}

case "${1:-demo}" in
    security)
        require_security_tools
        security
        exit 0
        ;;
    mutant)
        require_security_tools
        mutant
        exit 0
        ;;
esac

require_anvil

case "${1:-demo}" in
    setup)
        PAUSE=0
        setup
        echo
        status
        ;;
    status)
        status
        ;;
    skip)
        skip "${2:-600}"
        status
        ;;
    demo)
        setup
        cat <<'EOF'

Now:
  - MetaMask: network Anvil (http://127.0.0.1:8545, chain ID 31337), accounts 0 (creator, owner), 1 and 2 (backers).
    After an anvil restart without --state: Settings -> Developer tools -> Delete activity and nonce data, for each account.
  - Terminal 3: cd frontend && npm run dev, then http://localhost:5180
  - Votes in the seed last 2 minutes and the matching round 10 minutes: present right away.
EOF

        step "5. The matching round, as /round shows it"
        status
        echo
        echo "# the garden (1 large + 4 small backers) gets far more matching than the library (2 backers)"

        step "6. End the round: jump 10 minutes ahead"
        skip 600
        status
        echo
        echo "# now 'Revendica matching-ul' works for every campaign that reached its goal and is not cancelled"

        echo
        echo "Done. './demo.sh status' shows the round again, './demo.sh skip <seconds>' moves time forward."
        ;;
    *)
        echo "Usage: $0 [demo|setup|status|skip <seconds>|security|mutant]"
        exit 1
        ;;
esac
