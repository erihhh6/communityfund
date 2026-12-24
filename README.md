# CommunityFund: finanțare comunitară pe etape, cu matching quadratic

Proiect individual pentru cursul de Blockchain: smart-contracte în Solidity (Foundry) și o aplicație web3 în React (ethers v6).

1. Un **creator** lansează o campanie: titlu, descriere, imagine, țintă, durată și **etapele** proiectului (1–5, fiecare cu un procent din bani). Ținta se poate da în **ETH** sau în **USD**; o țintă în USD e convertită în ETH la creare, cu prețul dat de un oracol **Chainlink**.
2. **Donatorii** trimit ETH campaniei. La prima donație, fiecare primește automat un NFT „Supporter” (ERC-721).
3. Donațiile sunt completate dintr-un **fond de sponsorizare** (*matching pool*), împărțit între campanii după formula de **quadratic funding**. Formula favorizează proiectele susținute de mulți donatori mici.
4. Dacă ținta e atinsă, banii **nu** pleacă toți la creator. Rămân în contract și se eliberează pe etape:
   - prima etapă e un **avans**, plătit imediat;
   - pentru fiecare etapă următoare, creatorul publică o **dovadă** (de obicei pe IPFS), iar donatorii **votează**, fiecare cu greutatea sumei donate.
5. Dacă votul respinge o etapă sau creatorul nu acționează la timp, campania se **anulează**. Fiecare donator își retrage partea din banii rămași, iar partea de matching se întoarce în fond. Dacă ținta nu e atinsă, fiecare donator își recuperează toată suma.

## Arhitectură

```
                  Chainlink ETH/USD (AggregatorV3Interface; MockV3Aggregator pe anvil)
                        ▲ latestRoundData() la crearea unei campanii cu țintă în USD
                        │
CampaignFactory ──new──► Campaign (câte unul pentru fiecare campanie, cu etapele și voturile ei)
  │  │ new SupporterNFT() în constructor   │ nft.mint(backer) la prima donație
  │  ▼                                     ▼
  │ SupporterNFT ◄─────────────────────────┤
  │  └── onlyCampaign: întreabă factory.isCampaign(msg.sender)
  │                                        │ round.recordContribution(backer, amount) la fiecare donație
  └─new (startRound)──► MatchingRound ◄────┘
                         │ register(campaign): campaniile create cât runda e deschisă
                         └ claimMatching(campaign) ──► campaign.receiveMatching{value}()
```

O campanie trece prin cinci stări. Starea se calculează la fiecare apel din timp, sume, tranșe și voturi, fără vreo tranzacție de „finalizare”:

| Stare | Condiție | Ce se poate face |
|---|---|---|
| `Funding` | înainte de termen, avansul nu a fost luat | donații; creatorul ia avansul dacă ținta e atinsă (asta închide donațiile) |
| `InProgress` | ținta atinsă, mai sunt etape de plătit | creatorul cere votul (cu dovadă) și ia tranșele aprobate; donatorii votează |
| `Completed` | toate tranșele au fost plătite | – |
| `Failed` | termen expirat, ținta neatinsă | fiecare donator își recuperează toată suma |
| `Cancelled` | votul a respins etapa **sau** creatorul a depășit termenul de acțiune | fiecare donator își recuperează partea din ce a rămas; matching-ul rămas se întoarce în rundă |

**Regula votului:** o etapă e respinsă doar dacă voturile „nu” cântăresc mai mult decât cele „da”. Dacă nu votează nimeni sau e egalitate, etapa e aprobată. Donatorii inactivi nu blochează proiectul, dar o majoritate activă îl poate opri.

**Termenul de acțiune:** creatorul are un timp limitat (30 de minute pe anvil, 30 de zile pe o rețea reală) ca să ia avansul după termen, să ceară votul pentru etapa următoare și să ia o tranșă aprobată. Altfel campania se anulează și banii nu rămân blocați.

**Ținte în USD:** ținta în USD se convertește în wei **o singură dată**, la creare. De acolo campania lucrează doar în ETH, deci regulile de mai sus nu depind de cum se mișcă prețul ETH mai târziu. Ținta în USD rămâne salvată în contract, ca s-o afișeze aplicația.

### Matching quadratic

Owner-ul platformei pornește o **rundă de matching**, iar oricine o poate sponsoriza. Campaniile create cât runda e deschisă participă automat. Pentru fiecare campanie, cu `c_i` = totalul donat de donatorul i:

```
scor = (√c_1 + √c_2 + … + √c_n)² − (c_1 + c_2 + … + c_n)
matching = fond × scor / suma scorurilor tuturor campaniilor
```

Exemplu: trei campanii strâng câte 4 ETH, iar fondul are 9 ETH.

| Campanie | Donatori | Scor | Matching |
|---|---|---|---|
| A | 16 × 0,25 ETH | (16 × 0,5)² − 4 = 60 | 7,5 ETH |
| B | 4 × 1 ETH | (4 × 1)² − 4 = 12 | 1,5 ETH |
| C | 1 × 4 ETH | (2)² − 4 = 0 | 0 |

Ce contează pentru matching e **numărul** susținătorilor, nu mărimea donațiilor. Un singur donator, oricât de mare, nu aduce matching.

Formula se actualizează **incremental**, la fiecare donație, fără bucle: se scade √(suma veche a donatorului) și se adună √(suma nouă). După încheierea rundei, fiecare campanie care și-a atins ținta (și nu e anulată) își poate revendica partea. Matching-ul intră în fondurile campaniei și e eliberat pe etape, ca restul banilor. Partea campaniilor eșuate se întoarce la owner după termenul de revendicare.

## Cerințe: unde se găsesc

### Partea 1: contracte, obligatoriu

| Cerință | Unde |
|---|---|
| mapping | [`Campaign.contributions`, `hasVoted`](contracts/src/Campaign.sol#L115-L116), [`CampaignFactory.isCampaign`, `_campaignsByCreator`](contracts/src/CampaignFactory.sol#L32-L33), [`MatchingRound.projects`, `contributionOf`](contracts/src/MatchingRound.sol#L40-L41), [`SupporterNFT.campaignOf`](contracts/src/SupporterNFT.sol#L18) |
| address | `Campaign.creator`, `factory`, `round`, [`CampaignFactory.campaigns[]`](contracts/src/CampaignFactory.sol#L31), [`priceFeed`](contracts/src/CampaignFactory.sol#L27), [`SupporterNFT.factory`](contracts/src/SupporterNFT.sol#L13) |
| events | [`CampaignCreated`, `RoundStarted`](contracts/src/CampaignFactory.sol#L39-L40), [`Contributed`, `MilestoneReleased`, `MilestoneVoteRequested`, `Voted`, `Refunded`, `MatchingReceived`, `MatchingReturned`](contracts/src/Campaign.sol#L118-L124), [`Funded`, `ContributionRecorded`, `MatchingClaimed`, …](contracts/src/MatchingRound.sol#L44-L49) |
| modifiers | [`onlyCreator`](contracts/src/Campaign.sol#L145), [`inState`](contracts/src/Campaign.sol#L150), [`onlyCampaign`](contracts/src/SupporterNFT.sol#L22), [`onlyFactory`](contracts/src/MatchingRound.sol#L63), [`onlyProject`](contracts/src/MatchingRound.sol#L68), `onlyOwner` ([`startRound`](contracts/src/CampaignFactory.sol#L109), [`reclaimLeftover`](contracts/src/MatchingRound.sol#L161)), `nonReentrant` ([`refund`](contracts/src/Campaign.sol#L226), [`claimMilestone`](contracts/src/Campaign.sol#L246), [`claimMatching`](contracts/src/MatchingRound.sol#L132)) |
| external | [`contribute`](contracts/src/Campaign.sol#L193), [`vote`](contracts/src/Campaign.sol#L205), [`refund`](contracts/src/Campaign.sol#L226), [`claimMilestone`](contracts/src/Campaign.sol#L246), [`requestMilestoneVote`](contracts/src/Campaign.sol#L274), [`createCampaign`](contracts/src/CampaignFactory.sol#L75), [`createCampaignUsd`](contracts/src/CampaignFactory.sol#L90), [`startRound`](contracts/src/CampaignFactory.sol#L109), [`fund`](contracts/src/MatchingRound.sol#L86), [`claimMatching`](contracts/src/MatchingRound.sol#L132), [`mint`](contracts/src/SupporterNFT.sol#L34) |
| public | [`state()`](contracts/src/Campaign.sol#L291), [`totalFunds`](contracts/src/Campaign.sol#L312), [`refundableOf`](contracts/src/Campaign.sol#L317), [`nextDeadline`](contracts/src/Campaign.sol#L328), [`latestPrice`](contracts/src/CampaignFactory.sol#L131), [`isOpen`](contracts/src/MatchingRound.sol#L174), [`matchingOf`](contracts/src/MatchingRound.sol#L181) și getter-ele generate automat (`raised`, `goal`, `goalUsd`, `pool`, `contributions`, `campaigns`, …) |
| internal | [`_contribute`](contracts/src/Campaign.sol#L416), [`_actionDeadline`](contracts/src/Campaign.sol#L434), [`_trancheAmount`](contracts/src/Campaign.sol#L447), [`CampaignFactory._create`](contracts/src/CampaignFactory.sol#L166), funcțiile din [`CrowdfundMath`](contracts/src/libraries/CrowdfundMath.sol#L14-L49) |
| private | [`_send`](contracts/src/Campaign.sol#L460) |
| view | [`state`](contracts/src/Campaign.sol#L291), [`refundableOf`](contracts/src/Campaign.sol#L317), [`getMilestones`](contracts/src/Campaign.sol#L339), [`getSummary`](contracts/src/Campaign.sol#L360), [`latestPrice`](contracts/src/CampaignFactory.sol#L131), [`ethToUsd`](contracts/src/CampaignFactory.sol#L145), [`getCampaigns`](contracts/src/CampaignFactory.sol#L151), [`matchingOf`](contracts/src/MatchingRound.sol#L181), [`estimateMatching`](contracts/src/MatchingRound.sol#L188) |
| pure | [`CrowdfundMath.percent`](contracts/src/libraries/CrowdfundMath.sol#L14), [`timeLeft`](contracts/src/libraries/CrowdfundMath.sol#L20), [`share`](contracts/src/libraries/CrowdfundMath.sol#L25), [`usdToWei`](contracts/src/libraries/CrowdfundMath.sol#L32), [`weiToUsd`](contracts/src/libraries/CrowdfundMath.sol#L37), [`quadraticScore`](contracts/src/libraries/CrowdfundMath.sol#L46) |
| payable | [`contribute`](contracts/src/Campaign.sol#L193), [`receive`](contracts/src/Campaign.sol#L198), [`receiveMatching`](contracts/src/Campaign.sol#L384), [`fund`](contracts/src/MatchingRound.sol#L86), [`returnMatching`](contracts/src/MatchingRound.sol#L155) |
| transfer de ETH | primire: [`contribute`](contracts/src/Campaign.sol#L193) / [`receive`](contracts/src/Campaign.sol#L198) / [`fund`](contracts/src/MatchingRound.sol#L86); trimitere: `claimMilestone` / `refund` prin [`_send`](contracts/src/Campaign.sol#L462) (`call{value: ...}`), matching-ul din rundă în campanie ([`receiveMatching{value}`](contracts/src/MatchingRound.sol#L151)) și înapoi ([`returnMatching{value}`](contracts/src/Campaign.sol#L410)) |
| interacțiune între contracte | Factory creează [`SupporterNFT`](contracts/src/CampaignFactory.sol#L67), [`MatchingRound`](contracts/src/CampaignFactory.sol#L114) și [`Campaign`](contracts/src/CampaignFactory.sol#L195), apoi [înscrie campania în rundă](contracts/src/CampaignFactory.sol#L205); `Campaign` apelează [`nft.mint` și `round.recordContribution`](contracts/src/Campaign.sol#L427-L428); NFT-ul apelează [`factory.isCampaign`](contracts/src/SupporterNFT.sol#L23); factory-ul citește prețul din [feed-ul Chainlink](contracts/src/CampaignFactory.sol#L134) |
| deploy | [`Deploy.s.sol`](contracts/script/Deploy.s.sol) pe anvil |

### Partea 1: contracte, opțional

| Cerință | Unde |
|---|---|
| librării | OpenZeppelin: [`ERC721`](contracts/src/SupporterNFT.sol#L11), [`ReentrancyGuard`](contracts/src/Campaign.sol#L20), [`Ownable`](contracts/src/CampaignFactory.sol#L17), `Math.mulDiv` / `Math.sqrt`; librăria proprie [`CrowdfundMath`](contracts/src/libraries/CrowdfundMath.sol#L8) |
| teste | [`test/`](contracts/test): 143 de teste (unitare, fuzz, reentrancy); acoperire 100% în `src/` (linii, ramuri, funcții); 11 [invarianți](contracts/test/invariant/CommunityFundInvariant.t.sol) Foundry și un [harness Echidna](contracts/test/echidna/CommunityFundEchidna.sol) (9 proprietăți + aserțiuni); Slither analizat. Detalii în [Analiza de securitate](#analiza-de-securitate-slither-invarianți-echidna) |
| OOP și patterns | interfețele [`ICampaignFactory`](contracts/src/interfaces/ICampaignFactory.sol#L6), [`ISupporterNFT`](contracts/src/interfaces/ISupporterNFT.sol#L6), [`IMatchingRound`](contracts/src/interfaces/IMatchingRound.sol#L6) și [`AggregatorV3Interface`](contracts/src/interfaces/AggregatorV3Interface.sol#L6); moștenire din `ERC721` / `ReentrancyGuard` / `Ownable`; **Factory** ([`CampaignFactory`](contracts/src/CampaignFactory.sol#L17)), **Withdrawal** ([`refund`](contracts/src/Campaign.sol#L226), [`claimMatching`](contracts/src/MatchingRound.sol#L132): fiecare își cere singur banii, fără bucle peste donatori sau campanii), **State Machine** ([`state()`](contracts/src/Campaign.sol#L291)), **Library** ([`CrowdfundMath`](contracts/src/libraries/CrowdfundMath.sol#L8)), **Checks-Effects-Interactions** |
| standard ERC | ERC-721: [`SupporterNFT`](contracts/src/SupporterNFT.sol#L11) |
| IPFS | imaginile campaniilor demo și dovezile etapelor sunt pe IPFS (prin Pinata); contractul păstrează doar [`ipfs://<CID>`](contracts/script/Seed.s.sol#L29-L35), iar aplicația îl transformă în URL de gateway ([`resolveImage` / `resolveLink`](frontend/src/lib/format.js#L115-L125)). CID-ul e hash-ul conținutului, deci imaginea sau dovada nu pot fi schimbate pe ascuns |
| Oracle | Chainlink ETH/USD: [`createCampaignUsd`](contracts/src/CampaignFactory.sol#L90) convertește ținta din USD în wei cu [`latestPrice`](contracts/src/CampaignFactory.sol#L131), care respinge un preț invalid ([`InvalidPrice`](contracts/src/CampaignFactory.sol#L135)) sau învechit ([`StalePrice`](contracts/src/CampaignFactory.sol#L138)); [`ethToUsd`](contracts/src/CampaignFactory.sol#L145) pentru afișare. Pe anvil, feed-ul e [`MockV3Aggregator`](contracts/src/mocks/MockV3Aggregator.sol#L10) (3000 USD/ETH) |

### Partea 2: aplicația web

| Cerință | Unde |
|---|---|
| librărie web3 + provider (obligatoriu) | ethers v6: [`new BrowserProvider(window.ethereum)`](frontend/src/components/WalletProvider.jsx#L11) pentru semnare; un [`JsonRpcProvider`](frontend/src/components/WalletProvider.jsx#L44) direct la nodul rețelei pentru citiri și events |
| adresă și balance (obligatoriu) | [`Header`](frontend/src/components/Header.jsx#L10): adresa scurtată, [balance-ul](frontend/src/components/Header.jsx#L50) (în ETH și ≈ USD, reîmprospătat la fiecare bloc nou și după fiecare tranzacție), rețeaua curentă. [Schimbarea rețelei](frontend/src/components/WalletProvider.jsx#L117) se face cu `wallet_switchEthereumChain` / `wallet_addEthereumChain` |
| tranzacții (obligatoriu) | apeluri de funcții: [`createCampaign` / `createCampaignUsd`](frontend/src/pages/CreateCampaign.jsx#L129), [`contribute`](frontend/src/pages/CampaignDetails.jsx#L60), [`claimMilestone`](frontend/src/pages/CampaignDetails.jsx#L314), [`requestMilestoneVote`](frontend/src/pages/CampaignDetails.jsx#L318), [`vote`](frontend/src/pages/CampaignDetails.jsx#L329-L330), [`refund`](frontend/src/pages/CampaignDetails.jsx#L331), [`fund`](frontend/src/pages/Round.jsx#L299), [`claimMatching`](frontend/src/pages/Round.jsx#L118), [`startRound`](frontend/src/pages/Round.jsx#L369), [`returnMatching`](frontend/src/components/MatchingPanel.jsx#L58); transfer simplu: [`{ to: campaign, value }`](frontend/src/pages/CampaignDetails.jsx#L61) → [`signer.sendTransaction`](frontend/src/hooks/useTransaction.js#L107), primit de `receive()` |
| events / Observer (opțional) | live: [`factory.on('CampaignCreated')` și activitatea din toate campaniile](frontend/src/hooks/useCampaigns.js#L61-L64), [`contract.on(...)`](frontend/src/hooks/useCampaign.js#L198) pentru donații, tranșe, voturi, refund-uri și matching, [runda de matching](frontend/src/hooks/useMatchingRound.js#L84-L85) (sponsorizări, donații înregistrate, revendicări); istoric: [`queryFilter`](frontend/src/hooks/useCampaign.js#L149); NFT-ul meu: [`queryFilter(Transfer)`](frontend/src/hooks/useCampaign.js#L103). Listener-ele trec prin [`subscribe`](frontend/src/lib/subscribe.js#L18), care le oprește la demontare și face `on` / `off` pe rând |
| analiza gas-ului (opțional) | [`eth_estimateGas`](frontend/src/hooks/useTransaction.js#L50) + [`getFeeData`](frontend/src/hooks/useTransaction.js#L69) → [`GasEstimate`](frontend/src/components/GasEstimate.jsx#L4): unități de gas, preț în gwei și cost în ETH, afișate înainte de confirmare; [`gasLimit = estimare × 1,2`](frontend/src/hooks/useTransaction.js#L70) |
| starea tranzacțiilor (opțional) | [`useTransaction`](frontend/src/hooks/useTransaction.js#L35) + [`TxStatus`](frontend/src/components/TxStatus.jsx#L15): semnare → pending (hash) → confirmată (bloc, gas folosit, cost) / eșuată / respinsă; [custom errors decodate](frontend/src/lib/errors.js#L89) în mesaje în română |
| prețul ETH/USD | [`useEthPrice`](frontend/src/hooks/useEthPrice.js#L26) citește [`latestPrice()`](frontend/src/hooks/useEthPrice.js#L41) o dată pe minut; sumele au și echivalentul în USD ([`UsdValue`](frontend/src/components/UsdValue.jsx#L4), [`weiToUsdCents`](frontend/src/lib/format.js#L25), aceeași formulă ca în contract) |
| runda de matching | pagina [`/round`](frontend/src/pages/Round.jsx#L420): fondul, timpul rămas, proiectele cu matching-ul estimat live, formula explicată, sponsorizarea; pe pagina campaniei, [`MatchingPanel`](frontend/src/components/MatchingPanel.jsx#L45) și [„donația ta ar adăuga ≈ X ETH matching”](frontend/src/hooks/useCampaignMatching.js#L85) (`estimateMatching`, calculat de contract) |

## Detalii tehnice

- **Tranșele.** Tranșa etapei i = partea cumulată din fondurile totale (donații + matching) până la etapa i, minus ce s-a plătit deja. Ultima etapă ia restul, deci tranșele însumează exact fondurile ([`_trancheAmount`](contracts/src/Campaign.sol#L447)). Dacă matching-ul ajunge după avans, formula cumulativă îl împarte automat pe etapele rămase.
- **Refund proporțional.** La anulare, fiecare donator primește `contribuție × (total − plătit) / total` (`Math.mulDiv`), adică exact partea lui din ce a rămas. Partea de matching din rest ([`returnMatching`](contracts/src/Campaign.sol#L399)) se întoarce în rundă, nu la donatori. Rotunjirea în jos lasă cel mult 1 wei per donator în contract.
- **Votul nu se poate cumpăra.** Greutatea votului e contribuția, iar donațiile se închid odată cu luarea avansului, deci nimeni nu poate dona în timpul unui vot ca să-l întoarcă.
- **Matching-ul.** Runda ține pentru fiecare campanie `Σ √c_i`, `Σ c_i` și scorul, plus totalul scorurilor. La o donație se actualizează doar campania respectivă, în timp constant ([`recordContribution`](contracts/src/MatchingRound.sol#L106)). O donație făcută după încheierea rundei ajunge în campanie, dar nu mai contează la matching. Rădăcinile pătrate sunt rotunjite în jos (`Math.sqrt`), deci scorul unui singur donator poate ieși puțin sub 0; [`quadraticScore`](contracts/src/libraries/CrowdfundMath.sol#L46) îl limitează la 0.
- **Oracolul.** Sumele în USD sunt în cenți. `usdToWei` rotunjește în sus, ca ținta în ETH să valoreze cel puțin suma în USD. `latestPrice` verifică două lucruri: prețul e pozitiv, iar ultima actualizare nu e mai veche decât `maxPriceAge`.
- **Două provider-e.** Semnarea trece prin MetaMask (`BrowserProvider`). Citirile și events merg direct la nodul rețelei (`JsonRpcProvider`): sunt mai rapide decât prin MetaMask, iar campaniile se pot vedea și fără portofel conectat.
- **Blocul `pending` pe anvil.** Anvil creează blocuri doar când primește tranzacții, iar `eth_call` pe `latest` vede ora ultimului bloc. De aceea, pe anvil, citirile și estimările se fac pe `pending`, care folosește ora curentă ([`networks.js`](frontend/src/config/networks.js#L14)).
- **`useTransaction` centralizează fluxul.** Toate butoanele de tranzacție îl folosesc. Chiar înainte de trimitere refacem estimarea: dacă tranzacția ar da revert, utilizatorul vede eroarea decodată și nu plătește gas degeaba.
- **Mărimea contractelor.** Factory-ul conține codul de creare pentru `Campaign` și `MatchingRound`. Cu optimizer-ul pornit (`foundry.toml`), ocupă ~22,8 KB din limita de 24 KB (`forge build --sizes`).

## Scenariul de demo

Pregătire: anvil pornit, `./demo.sh` (sau `Deploy.s.sol` + `Seed.s.sol` + `npm run sync`) rulat **chiar înainte de demo** (runda de matching durează 10 minute, voturile 2 minute), `npm run dev`, conturile anvil 0, 1 și 2 importate în MetaMask.

1. **Runda de matching.** Pe pagina *Runda de matching*: fondul de 3 ETH și campaniile din seed, cu matching-ul estimat. „Grădina” (un donator mare și patru mici) primește ~2,1 ETH, iar „Biblioteca” (doi donatori) ~0,33 ETH. Formula e explicată pe pagină.
2. **Creezi o campanie cu etape.** Cu contul 0, din *Creează campanie*: țintă 1 ETH (sau 3 000 USD), etapele „Avans” 30% și „Finalizare” 70%. Estimarea gas-ului apare înainte de trimitere. Campania intră automat în rundă.
3. **Două conturi donează.** Cu contul 1: *Donează* (`contribute()`); aplicația arată dinainte cât matching adaugă donația. Cu contul 2: *Transfer direct* (`sendTransaction` → `receive()`). Fiecare primește un NFT Supporter, iar istoricul și matching-ul estimat se actualizează live.
4. **Creatorul ia avansul**, apoi **cere votul** cu o dovadă (`ipfs://<CID>`). Pe anvil, votul durează 2 minute.
5. **Donatorii votează.** Contul 1 apasă *Aprob*, contul 2 *Resping*. Voturile cântăresc cât a donat fiecare.
6. **Runda se încheie** (sau sari peste timp: `./demo.sh skip 600`). Oricine apasă *Revendică matching-ul*: suma intră în campanie, iar tranșa următoare crește.
7. **Tranșa sau anularea.** Dacă „da” a câștigat, creatorul ia tranșa (cu matching cu tot). Altfel campania e *Anulată*: fiecare donator apasă *Recuperează*, iar matching-ul rămas se trimite înapoi în rundă.
8. **Campaniile din seed** arată restul cazurilor: „Grădină comunitară” (țintă în USD), „Festival de film” (respinsă la vot → refund proporțional, fără matching) și „Concert caritabil” (eșuată după 2 minute → refund integral). După termenul de revendicare, owner-ul recuperează restul fondului.

## Securitate

- **Checks-Effects-Interactions:** în [`claimMilestone`](contracts/src/Campaign.sol#L246), [`refund`](contracts/src/Campaign.sol#L226), [`returnMatching`](contracts/src/Campaign.sol#L399), [`claimMatching`](contracts/src/MatchingRound.sol#L132) și [`_contribute`](contracts/src/Campaign.sol#L416), starea se actualizează înainte de orice apel extern.
- **`nonReentrant`** pe toate funcțiile care trimit ETH. Testele [`test_Refund_BlocksReentrancy` și `test_ClaimMilestone_BlocksReentrancy`](contracts/test/Campaign.t.sol) folosesc contracte atacatoare care cer refund, respectiv tranșa următoare, recursiv: al doilea apel e respins cu `ReentrancyGuardReentrantCall`.
- ETH pleacă din campanie dintr-un singur loc, [`_send`](contracts/src/Campaign.sol#L460), cu `call{value: ...}`. `transfer` și `send` sunt deprecate din Solidity 0.8.31.
- **Fără bucle nelimitate** în funcțiile care modifică starea: fiecare donator își cere singur refund-ul, fiecare campanie își revendică singură matching-ul (Withdrawal Pattern), scorul quadratic se actualizează incremental, iar buclele peste etape au cel mult 5 pași.
- **Matching-ul nu poate fi deturnat:** doar runda poate trimite matching unei campanii (`NotRound`), doar campaniile create de factory în timpul rundei pot înregistra donații (`onlyProject`), iar revendicarea plătește mereu campania, nu pe cel care apelează.
- **Limită cunoscută: atacul Sybil.** Matching-ul răsplătește numărul de donatori, iar un om își poate face mai multe portofele. Soluția obișnuită e verificarea identității donatorilor. Am lăsat-o deliberat afară, pentru că ar introduce o autoritate centrală care decide cine e „om real”.
- **Oracolul nu e crezut orbește:** preț ≤ 0 → `InvalidPrice`, preț mai vechi decât `maxPriceAge` → `StalePrice`. Prețul se folosește doar la creare, deci o manipulare ulterioară nu schimbă nicio campanie existentă.
- Erori custom în loc de `require` cu mesaje text (gas mai mic, decodabile în frontend).
- NFT-ul folosește `_mint`, nu `_safeMint`: fără callback către donator în mijlocul donației.
- `forge lint` nu raportează nimic. Cele câteva avertismente analizate și acceptate sunt dezactivate punctual în cod, fiecare cu motivul scris deasupra.

## Analiza de securitate: Slither, invarianți, Echidna

Pe lângă testele unitare și fuzz, contractele sunt verificate cu trei unelte, în stilul din laboratorul 10. Contractele nu au fost modificate pentru ele. `./demo.sh security` le rulează pe toate (fără anvil).

### Slither (analiză statică)

`cd contracts && slither .` ([`slither.config.json`](contracts/slither.config.json) exclude `lib/`, `test/` și `script/`) dă 17 rezultate, toate analizate. Niciunul nu e o problemă reală:

| Detector | Câte | Unde | De ce e în regulă |
|---|---|---|---|
| `timestamp` | 10 | `state`, `vote`, `claimMilestone`, `latestPrice`, `claimMatching`, … | termenele sunt de minute (pe anvil) sau zile; un validator poate muta `block.timestamp` cu câteva secunde, ceea ce nu schimbă nimic |
| `incorrect-equality` | 3 | `index == _milestones.length`, `amount == 0` în `reclaimLeftover` | primele compară contoare, nu sume de bani. A treia doar dă o eroare clară când runda e goală; ETH trimis forțat în rundă ar mări suma, nu ar bloca funcția |
| `low-level-calls` | 2 | [`_send`](contracts/src/Campaign.sol#L460), `reclaimLeftover` | `call{value:}` e varianta recomandată (`transfer`/`send` sunt deprecate); rezultatul e verificat (`TransferFailed`), iar funcțiile au `nonReentrant` |
| `unused-return` | 2 | `nft.mint`, `latestRoundData` | ID-ul NFT-ului nu e necesar; din `latestRoundData` folosim doar prețul și `updatedAt`, ambele verificate |

Nu apare niciun rezultat de tip `reentrancy-*`.

### Teste de invarianți (Foundry)

[`test/invariant/CommunityFundInvariant.t.sol`](contracts/test/invariant/CommunityFundInvariant.t.sol) pornește factory-ul, o rundă finanțată și două campanii (cu 3 etape și cu o singură tranșă). Un **handler** primește de la fuzzer secvențe aleatoare de acțiuni: donații, transferuri directe, voturi, cereri de vot, tranșe, refund-uri, revendicarea și returnarea matching-ului, sponsorizări, recuperarea restului și salturi în timp. Unul din cei trei donatori e un contract care încearcă reentrancy la fiecare refund. După **fiecare** apel, Foundry verifică 11 reguli (256 de secvențe × 200 de apeluri):

| Invariant | Ce înseamnă |
|---|---|
| `campaignAccounting` | balance-ul campaniei = donații + matching − tranșe − refund-uri − matching returnat, la wei |
| `refundsCovered` | campania poate plăti oricând toate refund-urile promise și partea de matching datorată rundei |
| `releasedWithinFunds`, `tranchesAddUpToReleased` | creatorul nu primește mai mult decât s-a strâns; tranșele însumează exact ce s-a plătit |
| `completedHoldsNothing` | o campanie finalizată nu mai ține niciun wei |
| `contributionsAddUp` | contribuțiile donatorilor însumează `raised` |
| `votesWithinRaised` | nicio etapă nu primește mai multe voturi decât s-a strâns |
| `oneNftPerBacking` | un NFT pentru fiecare campanie susținută; `backersCount` numără fiecare donator o dată |
| `quadraticIncremental` | scorul actualizat incremental (fără bucle) e egal cu formula recalculată complet |
| `matchingWithinPool` | părțile de matching nu depășesc fondul |
| `roundAccounting` | balance-ul rundei = fond − matching plătit + matching returnat − rest recuperat |

Variabilele „ghost” din handler rețin ce a **promis** contractul înainte de fiecare plată (`refundableOf`, `matchingOf`), iar invarianții le compară cu balance-urile reale.

### Echidna (fuzzing pe secvențe de tranzacții)

[`test/echidna/CommunityFundEchidna.sol`](contracts/test/echidna/CommunityFundEchidna.sol) are același sistem. Donatorii sunt contracte controlate de harness, iar unul încearcă reentrancy. Echidna mută timpul înainte între tranzacții (cel mult 2 ore). Două moduri, ca în laborator:
- **property** ([`echidna.yaml`](contracts/echidna.yaml)): după fiecare tranzacție, cele 9 funcții `echidna_*` (aceleași reguli ca invarianții) trebuie să întoarcă `true`;
  `echidna . --contract CommunityFundEchidna --config echidna.yaml`
- **assertion** ([`echidna-assertion.yaml`](contracts/echidna-assertion.yaml)): după fiecare acțiune, `assert`-uri despre ce a făcut exact apelul. Refund-ul plătește exact `refundableOf` și o singură dată, inclusiv atacatorului. Votul adaugă exact contribuția. Prima donație dă exact un NFT. Ultima tranșă golește campania. Revendicarea aduce exact `matchingOf`;
  `echidna . --contract CommunityFundAssertEchidna --config echidna-assertion.yaml`

Fiecare mod rulează 50 000 de tranzacții, iar toate proprietățile și aserțiunile trec.

### Testele chiar prind bug-uri?

`./demo.sh mutant` introduce pentru câteva momente bug-ul clasic de reentrancy în `refund()`: fără `nonReentrant`, iar contribuția se pune pe 0 abia după trimiterea banilor. Apoi rulează uneltele și pune fișierul la loc. Bug-ul e prins de `forge lint`, de Slither (`reentrancy-eth`), de testul unitar de reentrancy, de invarianți (`campaignAccounting`, `refundsCovered`) și de Echidna (`echidna_campaign_accounting`, `echidna_refunds_covered`).

## Rulare

### Pe scurt

```bash
anvil --state anvil-state.json             # terminalul 1
./demo.sh                                  # terminalul 2: teste, deploy, seed, sync, apoi runda de matching din terminal
cd frontend && npm run dev                 # terminalul 3: http://localhost:5180
```

- `./demo.sh setup` face aceiași pași fără pauze: teste, deploy, seed și sync.
- `./demo.sh status` arată runda și campaniile.
- `./demo.sh skip <secunde>` mută ceasul lui anvil înainte, de exemplu `600` pentru a încheia runda.
- `./demo.sh security` rulează Slither, invarianții și Echidna. `./demo.sh mutant` arată că uneltele prind un bug de reentrancy introdus temporar. Niciunul nu are nevoie de anvil, dar amândouă cer Slither (în `~/venv-security`) și Echidna, instalate ca în laboratorul 10.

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

# analiza de securitate (Slither și Echidna instalate ca în laboratorul 10)
forge test --match-contract CommunityFundInvariant
slither .
echidna . --contract CommunityFundEchidna --config echidna.yaml
echidna . --contract CommunityFundAssertEchidna --config echidna-assertion.yaml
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

Pe anvil ([`Deploy.s.sol`](contracts/script/Deploy.s.sol)):
- votul pentru o etapă durează 2 minute, iar termenul de acțiune al creatorului e de 30 de minute;
- prețul ETH/USD vine de la un `MockV3Aggregator` fix, de 3000 USD.

Pe o rețea reală, adresa feed-ului Chainlink ETH/USD și vârsta maximă a prețului se dau în `contracts/.env` (`ETH_USD_FEED`, `PRICE_MAX_AGE`), după [docs.chain.link](https://docs.chain.link/data-feeds).

`Seed.s.sol` (creator și owner: contul anvil 0; donatori: conturile 1–6):
- pornește o rundă de matching de 10 minute (plus 30 de minute pentru revendicare) și o sponsorizează cu 3 ETH;
- creează patru campanii demo, toate înscrise în rundă:

| Campanie | Țintă | Etape | Donații | Pentru demo |
|---|---|---|---|---|
| Bibliotecă pentru școala din sat | 1 ETH | 30% / 50% / 20% | 0,6 + 0,5 ETH | avansul e luat; votul pentru etapa 2 e deschis; ~0,33 ETH matching |
| Grădină comunitară în cartier | 15 000 USD (= 5 ETH) | 40% / 30% / 30% | 1 + 4 × 0,25 ETH | în finanțare; ținta e dată în USD; ~2,1 ETH matching dacă își atinge ținta |
| Festival de film în aer liber | 1 ETH | 40% / 60% | 0,7 + 0,4 ETH | avansul e luat; ambii donatori votează „nu”, deci se anulează și donatorii recuperează proporțional |
| Concert caritabil | 3 ETH | 100% | 0,5 + 0,3 ETH | expiră după 2 minute fără țintă; refund integral |

### Aplicația web

```bash
cd frontend
npm install
npm run sync      # ABI-urile din contracts/out + adresa factory-ului din contracts/broadcast
npm run dev       # http://localhost:5180
```

- `npm run sync` se rulează după fiecare deploy și după orice schimbare de ABI.
- Setările opționale (rețeaua implicită, RPC-uri, gateway IPFS) sunt în [`frontend/.env.example`](frontend/.env.example); se copiază în `.env.local`.
- În WSL, dacă browserul din Windows nu ajunge la serverul de dezvoltare: `npm run dev -- --host`.

**MetaMask:**
- Adaugă rețeaua: RPC `http://127.0.0.1:8545`, chain ID `31337`, simbol `ETH`.
- Importă conturile anvil 0, 1 și 2.
- După o repornire anvil fără `--state`, pentru fiecare cont, cu rețeaua Anvil selectată: Settings → Developer tools → *Delete activity and nonce data* (în versiunile mai vechi: Settings → Advanced → *Clear activity tab data*). Altfel MetaMask trimite un nonce vechi, iar tranzacția rămâne la nesfârșit „în așteptare”.
