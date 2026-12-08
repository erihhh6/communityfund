# CommunityFund: finanțare comunitară pe etape

Proiect individual pentru cursul de Blockchain: smart-contracte în Solidity (Foundry) și o aplicație web3 în React (ethers v6).

1. Un **creator** lansează o campanie: titlu, descriere, imagine, țintă în ETH, durată și **etapele** proiectului (1–5, fiecare cu un procent din bani).
2. **Donatorii** trimit ETH campaniei. La prima donație, fiecare primește automat un NFT „Supporter” (ERC-721).
3. Dacă ținta e atinsă, banii **nu** pleacă toți la creator. Rămân în contract și se eliberează pe etape:
   - prima etapă e un **avans**, plătit imediat;
   - pentru fiecare etapă următoare, creatorul publică o **dovadă** (de obicei pe IPFS), iar donatorii **votează**, fiecare cu greutatea sumei donate.
4. Dacă votul respinge o etapă sau creatorul nu acționează la timp, campania se **anulează**, iar fiecare donator își retrage partea din banii rămași. Dacă ținta nu e atinsă, fiecare donator își recuperează toată suma.

## Arhitectură

```
CampaignFactory ──new──► Campaign (câte unul pentru fiecare campanie, cu etapele și voturile ei)
      │ new SupporterNFT() în constructor      │ nft.mint(backer) la prima donație
      ▼                                        ▼
 SupporterNFT ◄────────────────────────────────┘
      └── modifier onlyCampaign: întreabă ICampaignFactory(factory).isCampaign(msg.sender)
```

O campanie trece prin cinci stări. Starea se calculează la fiecare apel din timp, sume, tranșe și voturi, fără vreo tranzacție de „finalizare”:

| Stare | Condiție | Ce se poate face |
|---|---|---|
| `Funding` | înainte de termen, avansul nu a fost luat | donații; creatorul ia avansul dacă ținta e atinsă (asta închide donațiile) |
| `InProgress` | ținta atinsă, mai sunt etape de plătit | creatorul cere votul (cu dovadă) și ia tranșele aprobate; donatorii votează |
| `Completed` | toate tranșele au fost plătite | – |
| `Failed` | termen expirat, ținta neatinsă | fiecare donator își recuperează toată suma |
| `Cancelled` | votul a respins etapa **sau** creatorul a depășit termenul de acțiune | fiecare donator își recuperează partea din ce a rămas |

**Regula votului:** o etapă e respinsă doar dacă voturile „nu” cântăresc mai mult decât cele „da”. Dacă nu votează nimeni sau e egalitate, etapa e aprobată. Donatorii inactivi nu blochează proiectul, dar o majoritate activă îl poate opri.

**Termenul de acțiune:** creatorul are un timp limitat (10 minute pe anvil, 30 de zile pe o rețea reală) ca să ia avansul după termen, să ceară votul pentru etapa următoare și să ia o tranșă aprobată. Altfel campania se anulează și banii nu rămân blocați.

## Cerințe: unde se găsesc

### Partea 1: contracte, obligatoriu

| Cerință | Unde |
|---|---|
| mapping | [`Campaign.contributions`, `hasVoted`](contracts/src/Campaign.sol#L97-L98), [`CampaignFactory.isCampaign`, `_campaignsByCreator`](contracts/src/CampaignFactory.sol#L22-L23), [`SupporterNFT.campaignOf`](contracts/src/SupporterNFT.sol#L18) |
| address | `Campaign.creator`, `factory`, [`CampaignFactory.campaigns[]`](contracts/src/CampaignFactory.sol#L21), [`SupporterNFT.factory`](contracts/src/SupporterNFT.sol#L13) |
| events | [`CampaignCreated`](contracts/src/CampaignFactory.sol#L25), [`Contributed`, `MilestoneReleased`, `MilestoneVoteRequested`, `Voted`, `Refunded`](contracts/src/Campaign.sol#L100-L104) |
| modifiers | [`onlyCreator`](contracts/src/Campaign.sol#L123), [`inState`](contracts/src/Campaign.sol#L128), [`onlyCampaign`](contracts/src/SupporterNFT.sol#L22), `nonReentrant` din OpenZeppelin ([`refund`](contracts/src/Campaign.sol#L202), [`claimMilestone`](contracts/src/Campaign.sol#L222)) |
| external | [`contribute`](contracts/src/Campaign.sol#L169), [`vote`](contracts/src/Campaign.sol#L181), [`refund`](contracts/src/Campaign.sol#L202), [`claimMilestone`](contracts/src/Campaign.sol#L222), [`requestMilestoneVote`](contracts/src/Campaign.sol#L250), [`createCampaign`](contracts/src/CampaignFactory.sol#L46), [`mint`](contracts/src/SupporterNFT.sol#L34) |
| public | [`state()`](contracts/src/Campaign.sol#L267), [`totalFunds`](contracts/src/Campaign.sol#L288), [`refundableOf`](contracts/src/Campaign.sol#L293), [`nextDeadline`](contracts/src/Campaign.sol#L304) și getter-ele generate automat (`raised`, `goal`, `contributions`, `campaigns`, …) |
| internal | [`_contribute`](contracts/src/Campaign.sol#L356), [`_actionDeadline`](contracts/src/Campaign.sol#L373), [`_trancheAmount`](contracts/src/Campaign.sol#L386), [`CrowdfundMath.percent` / `timeLeft` / `share`](contracts/src/libraries/CrowdfundMath.sol#L14-L27) |
| private | [`_send`](contracts/src/Campaign.sol#L398) |
| view | [`state`](contracts/src/Campaign.sol#L267), [`refundableOf`](contracts/src/Campaign.sol#L293), [`getMilestones`](contracts/src/Campaign.sol#L315), [`getSummary`](contracts/src/Campaign.sol#L335), [`getCampaigns`](contracts/src/CampaignFactory.sol#L82), [`getCampaignsByCreator`](contracts/src/CampaignFactory.sol#L87) |
| pure | [`CrowdfundMath.percent`](contracts/src/libraries/CrowdfundMath.sol#L14), [`timeLeft`](contracts/src/libraries/CrowdfundMath.sol#L20), [`share`](contracts/src/libraries/CrowdfundMath.sol#L25) |
| payable | [`contribute`](contracts/src/Campaign.sol#L169), [`receive`](contracts/src/Campaign.sol#L174) |
| transfer de ETH | primire: [`contribute`](contracts/src/Campaign.sol#L169) / [`receive`](contracts/src/Campaign.sol#L174); trimitere: `claimMilestone` / `refund` prin [`_send`](contracts/src/Campaign.sol#L400) (`call{value: ...}`) |
| interacțiune între contracte | Factory creează [`SupporterNFT`](contracts/src/CampaignFactory.sol#L38) și [`Campaign`](contracts/src/CampaignFactory.sol#L69); `Campaign` apelează [`nft.mint`](contracts/src/Campaign.sol#L367); NFT-ul apelează [`factory.isCampaign`](contracts/src/SupporterNFT.sol#L23) |
| deploy | [`Deploy.s.sol`](contracts/script/Deploy.s.sol) pe anvil |

### Partea 1: contracte, opțional

| Cerință | Unde |
|---|---|
| librării | OpenZeppelin: [`ERC721`](contracts/src/SupporterNFT.sol#L11), [`ReentrancyGuard`](contracts/src/Campaign.sol#L17), `Math.mulDiv`; librăria proprie [`CrowdfundMath`](contracts/src/libraries/CrowdfundMath.sol#L8) |
| teste | [`test/`](contracts/test): 85 de teste (unitare, fuzz, reentrancy); acoperire 99,4% din linii, 100% din ramuri |
| OOP și patterns | interfețele [`ICampaignFactory`](contracts/src/interfaces/ICampaignFactory.sol#L6) / [`ISupporterNFT`](contracts/src/interfaces/ISupporterNFT.sol#L6); moștenire din `ERC721` / `ReentrancyGuard`; **Factory** ([`CampaignFactory`](contracts/src/CampaignFactory.sol#L11)), **Withdrawal** ([`refund`](contracts/src/Campaign.sol#L202): fiecare donator își cere singur banii, fără bucle peste donatori), **State Machine** ([`state()`](contracts/src/Campaign.sol#L267)), **Library** ([`CrowdfundMath`](contracts/src/libraries/CrowdfundMath.sol#L8)), **Checks-Effects-Interactions** |
| standard ERC | ERC-721: [`SupporterNFT`](contracts/src/SupporterNFT.sol#L11) |
| IPFS | imaginile campaniilor demo și dovezile etapelor sunt pe IPFS (prin Pinata); contractul păstrează doar [`ipfs://<CID>`](contracts/script/Seed.s.sol#L22-L27), iar aplicația îl transformă în URL de gateway ([`resolveImage` / `resolveLink`](frontend/src/lib/format.js#L62-L70)). CID-ul e hash-ul conținutului, deci imaginea sau dovada nu pot fi schimbate pe ascuns |

### Partea 2: aplicația web

| Cerință | Unde |
|---|---|
| librărie web3 + provider (obligatoriu) | ethers v6: [`new BrowserProvider(window.ethereum)`](frontend/src/components/WalletProvider.jsx#L10) pentru semnare; un [`JsonRpcProvider`](frontend/src/components/WalletProvider.jsx#L43) direct la nodul rețelei pentru citiri și events |
| adresă și balance (obligatoriu) | [`Header`](frontend/src/components/Header.jsx#L7): adresa scurtată, [balance-ul](frontend/src/components/Header.jsx#L40) (reîmprospătat la fiecare bloc nou și după fiecare tranzacție), rețeaua curentă. [Schimbarea rețelei](frontend/src/components/WalletProvider.jsx#L116) se face cu `wallet_switchEthereumChain` / `wallet_addEthereumChain` |
| tranzacții (obligatoriu) | apeluri de funcții: [`createCampaign`](frontend/src/pages/CreateCampaign.jsx#L74), [`contribute`](frontend/src/pages/CampaignDetails.jsx#L39), [`claimMilestone`](frontend/src/pages/CampaignDetails.jsx#L229), [`requestMilestoneVote`](frontend/src/pages/CampaignDetails.jsx#L233), [`vote`](frontend/src/pages/CampaignDetails.jsx#L244-L245), [`refund`](frontend/src/pages/CampaignDetails.jsx#L246); transfer simplu: [`{ to: campaign, value }`](frontend/src/pages/CampaignDetails.jsx#L40) → [`signer.sendTransaction`](frontend/src/hooks/useTransaction.js#L107), primit de `receive()` |
| events / Observer (opțional) | live: [`factory.on('CampaignCreated')` și activitatea din toate campaniile](frontend/src/hooks/useCampaigns.js#L52-L55), [`contract.on(...)`](frontend/src/hooks/useCampaign.js#L186) pentru donații, tranșe, cereri de vot, voturi și refund-uri; istoric: [`queryFilter`](frontend/src/hooks/useCampaign.js#L140); NFT-ul meu: [`queryFilter(Transfer)`](frontend/src/hooks/useCampaign.js#L94). Listener-ele se opresc la demontare (`off`) |
| analiza gas-ului (opțional) | [`eth_estimateGas`](frontend/src/hooks/useTransaction.js#L50) + [`getFeeData`](frontend/src/hooks/useTransaction.js#L69) → [`GasEstimate`](frontend/src/components/GasEstimate.jsx#L4): unități de gas, preț în gwei și cost în ETH, afișate înainte de confirmare; [`gasLimit = estimare × 1,2`](frontend/src/hooks/useTransaction.js#L70) |
| starea tranzacțiilor (opțional) | [`useTransaction`](frontend/src/hooks/useTransaction.js#L35) + [`TxStatus`](frontend/src/components/TxStatus.jsx#L15): semnare → pending (hash) → confirmată (bloc, gas folosit, cost) / eșuată / respinsă; [custom errors decodate](frontend/src/lib/errors.js#L66) în mesaje în română |

## Detalii tehnice

- **Tranșele.** Tranșa etapei i = partea cumulată din totalul strâns până la etapa i, minus ce s-a plătit deja. Ultima etapă ia restul, deci tranșele însumează exact suma strânsă ([`_trancheAmount`](contracts/src/Campaign.sol#L386)). Aplicația afișează aceleași sume, calculate cu aceeași formulă.
- **Refund proporțional.** La anulare, fiecare donator primește `contribuție × (total − plătit) / total` (`Math.mulDiv`), adică exact partea lui din ce a rămas. Rotunjirea în jos lasă cel mult 1 wei per donator în contract.
- **Votul nu se poate cumpăra.** Greutatea votului e contribuția, iar donațiile se închid odată cu luarea avansului, deci nimeni nu poate dona în timpul unui vot ca să-l întoarcă.
- **Două provider-e.** Semnarea trece prin MetaMask (`BrowserProvider`). Citirile și events merg direct la nodul rețelei (`JsonRpcProvider`): sunt mai rapide decât prin MetaMask, care verifică blocurile noi mai rar, iar campaniile se pot vedea și fără portofel conectat.
- **Blocul `pending` pe anvil.** Anvil creează blocuri doar când primește tranzacții, iar `eth_call` pe `latest` vede ora ultimului bloc. Fără o tranzacție nouă, o campanie expirată sau un vot încheiat ar părea încă deschise. De aceea, pe anvil, citirile și estimările se fac pe `pending`, care folosește ora curentă ([`networks.js`](frontend/src/config/networks.js#L14)). Numărătorile inverse pornesc tot de la ora lanțului, nu de la ceasul calculatorului.
- **`useTransaction` centralizează fluxul.** Toate butoanele de tranzacție îl folosesc. Chiar înainte de trimitere refacem estimarea: dacă tranzacția ar da revert, utilizatorul vede eroarea decodată și nu plătește gas degeaba.

## Scenariul de demo

Pregătire: anvil pornit, `Deploy.s.sol` + `Seed.s.sol` rulate **chiar înainte de demo** (voturile din seed durează 2 minute), `npm run sync && npm run dev`, conturile anvil 0, 1 și 2 importate în MetaMask.

1. **Creezi o campanie cu etape.** Cu contul 0, din *Creează campanie*: țintă 1 ETH, etapele „Avans” 30% și „Finalizare” 70%. Estimarea gas-ului apare înainte de trimitere. După confirmare se deschide pagina campaniei, iar campania apare live pe pagina principală.
2. **Două conturi donează.** Cu contul 1: *Donează* (`contribute()`); cu contul 2: *Transfer direct* (`sendTransaction` → `receive()`). Fiecare primește la prima donație un NFT Supporter, iar istoricul se actualizează live.
3. **Creatorul ia avansul.** Cu contul 0: *Retrage avansul*. Primește 30%, iar donațiile se închid.
4. **Creatorul cere votul.** Introduce dovada (`ipfs://<CID>`) și apasă *Cere votul*. Pe anvil, votul durează 2 minute.
5. **Donatorii votează.** Contul 1 apasă *Aprob*, contul 2 *Resping*. Voturile cântăresc cât a donat fiecare, iar rezultatul se vede live.
6. **Tranșa sau anularea.** După vot: dacă „da” a câștigat, creatorul ia tranșa și campania devine *Finalizată*. Altfel, campania e *Anulată* și fiecare donator apasă *Recuperează* și primește partea lui din banii rămași.
7. **Campaniile din seed** arată restul cazurilor: „Festival de film” (respinsă la vot → refund proporțional) și „Concert caritabil” (eșuată după 2 minute → refund integral). Pentru a sări peste timp: `cast rpc evm_increaseTime 180 && cast rpc evm_mine`.

## Securitate

- **Checks-Effects-Interactions:** în [`claimMilestone`](contracts/src/Campaign.sol#L222), [`refund`](contracts/src/Campaign.sol#L202) și [`_contribute`](contracts/src/Campaign.sol#L356), starea se actualizează înainte de orice apel extern.
- **`nonReentrant`** pe ambele funcții care trimit ETH. Testele [`test_Refund_BlocksReentrancy` și `test_ClaimMilestone_BlocksReentrancy`](contracts/test/Campaign.t.sol) folosesc contracte atacatoare care cer refund, respectiv tranșa următoare, recursiv: al doilea apel e respins cu `ReentrancyGuardReentrantCall`.
- ETH pleacă dintr-un singur loc, [`_send`](contracts/src/Campaign.sol#L398), cu `call{value: ...}`. `transfer` și `send` sunt deprecate din Solidity 0.8.31.
- **Fără bucle nelimitate** în funcțiile care modifică starea: fiecare donator își cere singur refund-ul (Withdrawal Pattern), iar buclele peste etape au cel mult 5 pași.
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

Pe anvil, votul pentru o etapă durează 2 minute, iar termenul de acțiune al creatorului e de 10 minute ([`Deploy.s.sol`](contracts/script/Deploy.s.sol)). `Seed.s.sol` creează patru campanii demo (creator: contul anvil 0; donatori: conturile 1 și 2):

| Campanie | Țintă | Etape | Donații | Pentru demo |
|---|---|---|---|---|
| Bibliotecă pentru școala din sat | 1 ETH | 30% / 50% / 20% | 0,6 + 0,5 ETH | avansul e luat; votul pentru etapa 2 e deschis |
| Grădină comunitară în cartier | 5 ETH | 40% / 30% / 30% | 1 ETH | în finanțare |
| Festival de film în aer liber | 1 ETH | 40% / 60% | 0,7 + 0,4 ETH | avansul e luat; ambii donatori votează „nu”, deci se anulează și donatorii recuperează proporțional |
| Concert caritabil | 3 ETH | 100% | 0,5 + 0,3 ETH | expiră după 2 minute fără țintă; refund integral |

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
