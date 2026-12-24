import { Tree } from './clay'

/** The neighbourhood's hills close the page. */
export default function Footer() {
  return (
    <footer className="footer">
      <svg className="footer__hills" viewBox="0 0 1440 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <path className="footer__hill-back" d="M0 170V96c180-60 340-60 520-20s360 40 520-6 280-30 400 6v94Z" />
        <Tree x={250} y={104} s={0.62} />
        <Tree x={306} y={112} s={0.8} color="#25835a" />
        <Tree x={1130} y={96} s={0.76} color="#25835a" />
        <Tree x={1188} y={98} s={0.56} />
        <g transform="translate(1010 34)">
          <rect x="8" y="26" width="58" height="50" rx="8" fill="#fff3e2" filter="url(#clay-small)" />
          <path d="M2 32c-4-1-5-6-1-8L31 3c4-3 8-3 12 0l30 21c4 2 3 7-1 8Z" fill="#f2603c" filter="url(#clay-small)" />
          <path className="scene__door" d="M29 76V56c0-12 16-12 16 0v20Z" />
        </g>
        <path className="footer__hill" d="M0 170v-40c220-46 420-34 640-8s520 24 800-22v70Z" />
      </svg>
      <p>CommunityFund · proiect Blockchain · Solidity + React + ethers v6</p>
    </footer>
  )
}
