# CrowdFund: dApp de crowdfunding

Proiect individual pentru cursul de Blockchain: smart-contracte în Solidity (Foundry) și o aplicație web3 în React (ethers v6).

1. Un **creator** lansează o campanie: titlu, descriere, imagine, țintă în ETH, durată.
2. **Donatorii** trimit ETH campaniei. La prima donație, fiecare primește automat un NFT „Supporter” (ERC-721).
3. Dacă ținta e atinsă, creatorul **retrage** banii.
4. Dacă termenul expiră fără ca ținta să fie atinsă, fiecare donator își **recuperează** banii (refund).

## Arhitectură

```
CampaignFactory ──new──► Campaign (câte unul pentru fiecare campanie)
      │ new SupporterNFT() în constructor      │ nft.mint(backer) la prima donație
      ▼                                        ▼
 SupporterNFT ◄────────────────────────────────┘
      └── modifier onlyCampaign: întreabă ICampaignFactory(factory).isCampaign(msg.sender)
```

O campanie trece prin trei stări, calculate la fiecare apel din timp, suma strânsă și retragere:

| Stare | Condiție | Ce se poate face |
|---|---|---|
| `Active` | înainte de termen și banii nu au fost retrași | donații; retragere, dacă ținta e atinsă |
| `Successful` | ținta atinsă, iar banii au fost retrași sau termenul a expirat | retragere (o singură dată) |
| `Failed` | termen expirat, ținta neatinsă | refund pentru fiecare donator |

## Cerințe: unde se găsesc

### Partea 1: contracte, obligatoriu

| Cerință | Unde |
|---|---|
| mapping | [`Campaign.contributions`](contracts/src/Campaign.sol#L46), [`CampaignFactory.isCampaign`](contracts/src/CampaignFactory.sol#L18), [`_campaignsByCreator`](contracts/src/CampaignFactory.sol#L19), [`SupporterNFT.campaignOf`](contracts/src/SupporterNFT.sol#L18) |
| address | [`Campaign.creator`, `factory`](contracts/src/Campaign.sol#L32-L33), [`CampaignFactory.campaigns[]`](contracts/src/CampaignFactory.sol#L17), [`SupporterNFT.factory`](contracts/src/SupporterNFT.sol#L13) |
| events | [`CampaignCreated`](contracts/src/CampaignFactory.sol#L21), [`Contributed`, `Withdrawn`, `Refunded`](contracts/src/Campaign.sol#L48-L50) |
| modifiers | [`onlyCreator`](contracts/src/Campaign.sol#L60), [`inState`](contracts/src/Campaign.sol#L65), [`onlyCampaign`](contracts/src/SupporterNFT.sol#L22), `nonReentrant` din OpenZeppelin ([`withdraw`](contracts/src/Campaign.sol#L104), [`refund`](contracts/src/Campaign.sol#L116)) |
| external | [`contribute`](contracts/src/Campaign.sol#L94), [`withdraw`](contracts/src/Campaign.sol#L104), [`refund`](contracts/src/Campaign.sol#L116), [`createCampaign`](contracts/src/CampaignFactory.sol#L35), [`mint`](contracts/src/SupporterNFT.sol#L34) |
| public | [`state()`](contracts/src/Campaign.sol#L129) și getter-ele generate automat (`raised`, `goal`, `contributions`, `campaigns`, …) |
| internal | [`_contribute`](contracts/src/Campaign.sol#L162), [`CrowdfundMath.percent` / `timeLeft`](contracts/src/libraries/CrowdfundMath.sol#L9-L17) |
| private | [`_send`](contracts/src/Campaign.sol#L178) |
| view | [`state`](contracts/src/Campaign.sol#L129), [`progressPercent`](contracts/src/Campaign.sol#L136), [`timeLeft`](contracts/src/Campaign.sol#L141), [`getSummary`](contracts/src/Campaign.sol#L146), [`getCampaigns`](contracts/src/CampaignFactory.sol#L60), [`getCampaignsByCreator`](contracts/src/CampaignFactory.sol#L65) |
| pure | [`CrowdfundMath.percent`](contracts/src/libraries/CrowdfundMath.sol#L9), [`CrowdfundMath.timeLeft`](contracts/src/libraries/CrowdfundMath.sol#L15) |
| payable | [`contribute`](contracts/src/Campaign.sol#L94), [`receive`](contracts/src/Campaign.sol#L99) |
| transfer de ETH | primire: [`contribute`](contracts/src/Campaign.sol#L94) / [`receive`](contracts/src/Campaign.sol#L99); trimitere: `withdraw` / `refund` prin [`_send`](contracts/src/Campaign.sol#L180) (`call{value: ...}`) |
| interacțiune între contracte | Factory creează [`SupporterNFT`](contracts/src/CampaignFactory.sol#L28) și [`Campaign`](contracts/src/CampaignFactory.sol#L47); `Campaign` apelează [`nft.mint`](contracts/src/Campaign.sol#L173); NFT-ul apelează [`factory.isCampaign`](contracts/src/SupporterNFT.sol#L23) |
| deploy | [`Deploy.s.sol`](contracts/script/Deploy.s.sol) pe anvil ✅; Sepolia: în curând |

### Partea 1: contracte, opțional

| Cerință | Unde |
|---|---|
| librării | OpenZeppelin: [`ERC721`](contracts/src/SupporterNFT.sol#L11), [`ReentrancyGuard`](contracts/src/Campaign.sol#L12); librăria proprie [`CrowdfundMath`](contracts/src/libraries/CrowdfundMath.sol#L6) |
| teste | [`test/`](contracts/test): 45 de teste (unitare, fuzz, reentrancy), acoperire 100% |
| OOP și patterns | interfețele [`ICampaignFactory`](contracts/src/interfaces/ICampaignFactory.sol#L6) / [`ISupporterNFT`](contracts/src/interfaces/ISupporterNFT.sol#L6); moștenire din `ERC721` / `ReentrancyGuard`; **Factory** ([`CampaignFactory`](contracts/src/CampaignFactory.sol#L11)), **Withdrawal** ([`refund`](contracts/src/Campaign.sol#L116): fiecare donator își cere singur banii), **Library** ([`CrowdfundMath`](contracts/src/libraries/CrowdfundMath.sol#L6)), **Checks-Effects-Interactions** |
| standard ERC | ERC-721: [`SupporterNFT`](contracts/src/SupporterNFT.sol#L11) |
| IPFS | imaginile campaniilor demo sunt urcate pe IPFS (prin Pinata); contractul păstrează doar [`ipfs://<CID>`](contracts/script/Seed.s.sol#L15-L19), iar aplicația îl transformă în URL de gateway ([`resolveImage`](frontend/src/lib/format.js#L57)). CID-ul e hash-ul conținutului, deci imaginea nu poate fi schimbată pe ascuns. Formularul de creare acceptă și el `ipfs://<CID>` |

### Partea 2: aplicația web

| Cerință | Unde |
|---|---|
| librărie web3 + provider (obligatoriu) | ethers v6: [`new BrowserProvider(window.ethereum)`](frontend/src/components/WalletProvider.jsx#L10) pentru semnare; un [`JsonRpcProvider`](frontend/src/components/WalletProvider.jsx#L43) direct la nodul rețelei pentru citiri și events |
| adresă și balance (obligatoriu) | [`Header`](frontend/src/components/Header.jsx#L7): adresa scurtată, [balance-ul](frontend/src/components/Header.jsx#L40) (reîmprospătat la fiecare bloc nou și după fiecare tranzacție), rețeaua curentă. [Schimbarea rețelei](frontend/src/components/WalletProvider.jsx#L116) se face cu `wallet_switchEthereumChain` / `wallet_addEthereumChain` |
| tranzacții (obligatoriu) | apeluri de funcții: [`createCampaign`](frontend/src/pages/CreateCampaign.jsx#L59), [`contribute`](frontend/src/pages/CampaignDetails.jsx#L23), [`withdraw`](frontend/src/pages/CampaignDetails.jsx#L99), [`refund`](frontend/src/pages/CampaignDetails.jsx#L100); transfer simplu: [`{ to: campaign, value }`](frontend/src/pages/CampaignDetails.jsx#L24) → [`signer.sendTransaction`](frontend/src/hooks/useTransaction.js#L104), primit de `receive()` |
| events / Observer (opțional) | live: [`factory.on('CampaignCreated')`](frontend/src/hooks/useCampaigns.js#L53), [donațiile din toate campaniile](frontend/src/hooks/useCampaigns.js#L56), [`contract.on(...)`](frontend/src/hooks/useCampaign.js#L162) în pagina de detalii; istoric: [`queryFilter`](frontend/src/hooks/useCampaign.js#L117); NFT-ul meu: [`queryFilter(Transfer)`](frontend/src/hooks/useCampaign.js#L71). Listener-ele se opresc la demontare (`off`) |
| analiza gas-ului (opțional) | [`eth_estimateGas`](frontend/src/hooks/useTransaction.js#L47) + [`getFeeData`](frontend/src/hooks/useTransaction.js#L66) → [`GasEstimate`](frontend/src/components/GasEstimate.jsx#L4): unități de gas, preț în gwei și cost în ETH, afișate înainte de confirmare; [`gasLimit = estimare × 1,2`](frontend/src/hooks/useTransaction.js#L104) |
| starea tranzacțiilor (opțional) | [`useTransaction`](frontend/src/hooks/useTransaction.js#L32) + [`TxStatus`](frontend/src/components/TxStatus.jsx#L15): semnare → pending (hash) → confirmată (bloc, gas folosit, cost) / eșuată / respinsă; [custom errors decodate](frontend/src/lib/errors.js#L53) în mesaje în română |

## Detalii tehnice ale aplicației web

- **Două provider-e.** Semnarea trece prin MetaMask (`BrowserProvider`). Citirile și events merg direct la nodul rețelei (`JsonRpcProvider`): sunt mai rapide decât prin MetaMask, care verifică blocurile noi mai rar, iar campaniile se pot vedea și fără portofel conectat.
- **Blocul `pending` pe anvil.** Anvil creează blocuri doar când primește tranzacții, iar `eth_call` pe `latest` vede ora ultimului bloc. Fără o tranzacție nouă, o campanie expirată ar părea încă activă, iar estimarea pentru refund ar da revert. De aceea, pe anvil, citirile și estimările se fac pe `pending`, care folosește ora curentă ([`networks.js`](frontend/src/config/networks.js#L14)). Pe Sepolia apare un bloc la ~12 s, așa că `latest` e suficient.
- **`useTransaction` centralizează fluxul.** Toate butoanele de tranzacție îl folosesc. Chiar înainte de trimitere refacem estimarea: dacă tranzacția ar da revert, utilizatorul vede eroarea decodată și nu plătește gas degeaba.
- **Timpul rămas** pornește de la `timeLeft()` citit din contract, adică după ceasul lanțului (contează după `evm_increaseTime`), și scade apoi local. La expirare, campania se recitește.

## Scenariul de demo

Pregătire: anvil pornit, `Deploy.s.sol` + `Seed.s.sol` rulate, `npm run sync && npm run dev`, conturile anvil 0, 1 și 2 importate în MetaMask.

1. **Creezi o campanie.** Cu contul 0, din *Creează campanie*: estimarea gas-ului apare înainte de trimitere. După confirmare se deschide pagina campaniei, iar campania apare live pe pagina principală.
2. **Două conturi donează.** Cu contul 1: *Donează* (`contribute()`); cu contul 2: *Transfer direct* (`sendTransaction` → `receive()`). Fiecare primește la prima donație un NFT Supporter (vizibil în panoul *Contul tău*), iar istoricul se actualizează live.
3. **Ținta e atinsă.** Bara de progres devine verde și apare eticheta „Ținta atinsă”.
4. **Creatorul retrage banii.** Cu contul 0: *Retrage*. Campania trece în *Reușite*.
5. **O campanie expiră și donatorii primesc refund.** „Concert caritabil” din seed expiră după 2 minute (sau imediat, cu `cast rpc evm_increaseTime 180`). Cu contul 1 sau 2: *Refund*, iar suma revine în portofel.

## Securitate

- **Checks-Effects-Interactions:** în [`withdraw`](contracts/src/Campaign.sol#L104), [`refund`](contracts/src/Campaign.sol#L116) și [`_contribute`](contracts/src/Campaign.sol#L162), starea se actualizează înainte de orice apel extern.
- **`nonReentrant`** pe ambele funcții care trimit ETH. Testul [`test_Refund_BlocksReentrancy`](contracts/test/Campaign.t.sol) folosește un contract atacator care cere refund recursiv: al doilea apel e respins cu `ReentrancyGuardReentrantCall`.
- ETH pleacă dintr-un singur loc, [`_send`](contracts/src/Campaign.sol#L178), cu `call{value: ...}`. `transfer` și `send` sunt deprecate din Solidity 0.8.31.
- Erori custom în loc de `require` cu mesaje text (gas mai mic, decodabile în frontend).
- NFT-ul folosește `_mint`, nu `_safeMint`: fără callback către donator în mijlocul donației.
- `forge lint` nu raportează nimic. Cele câteva avertismente analizate și acceptate sunt dezactivate punctual în cod, fiecare cu motivul scris deasupra.

## Rulare

### Cerințe
- [Foundry](https://getfoundry.sh) (testat cu 1.8.5)
- Node.js LTS (testat cu 24.22)
- MetaMask

### Contracte

```bash
cd contracts
# lib/ nu e pe git; dependențele se reinstalează cu:
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts --no-git

forge build
forge test -vvv
forge test --gas-report
forge coverage --no-match-coverage "script|test"
```

### Deploy local (anvil)

```bash
# terminal 1: --state păstrează contractele între reporniri
anvil --state anvil-state.json            # dacă MetaMask din Windows nu se conectează: adaugă --host 0.0.0.0

# terminal 2, în contracts/
export ANVIL_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   # anvil account 0, cheie publică, DOAR local
forge script script/Deploy.s.sol --rpc-url anvil --broadcast --private-key $ANVIL_KEY
forge script script/Seed.s.sol   --rpc-url anvil --broadcast --private-key $ANVIL_KEY
```

`Seed.s.sol` creează trei campanii demo, cu imaginile pe IPFS (creator: contul anvil 0; donatori: conturile 1 și 2):

| Campanie | Țintă | Durată | Donații | Pentru demo |
|---|---|---|---|---|
| Bibliotecă pentru școala din sat | 1 ETH | 7 zile | 0,6 + 0,5 ETH | ținta e atinsă, creatorul poate retrage |
| Grădină comunitară în cartier | 5 ETH | 30 de zile | 1 ETH | campanie activă |
| Concert caritabil | 3 ETH | 2 minute | 0,5 + 0,3 ETH | expiră, donatorii cer refund |

Pentru a sări peste timp pe anvil: `cast rpc evm_increaseTime 3600 && cast rpc evm_mine`.

### Aplicația web

```bash
cd frontend
npm install
npm run sync      # ABI-urile din contracts/out + adresa factory-ului din contracts/broadcast
npm run dev       # http://localhost:5173
```

- `npm run sync` se rulează după fiecare deploy și după orice schimbare de ABI.
- Setările opționale (rețeaua implicită, RPC-uri, gateway IPFS) sunt în [`frontend/.env.example`](frontend/.env.example); se copiază în `.env.local`.
- În WSL, dacă browserul din Windows nu ajunge la serverul de dezvoltare: `npm run dev -- --host`.

**MetaMask:**
- Adaugă rețeaua: RPC `http://127.0.0.1:8545`, chain ID `31337`, simbol `ETH`.
- Importă conturile anvil 0, 1 și 2.
- După o repornire anvil fără `--state`, pentru fiecare cont, cu rețeaua Anvil selectată: Settings → Developer tools → *Delete activity and nonce data* (în versiunile mai vechi: Settings → Advanced → *Clear activity tab data*). Altfel MetaMask trimite un nonce vechi, iar tranzacția rămâne la nesfârșit „în așteptare”.
