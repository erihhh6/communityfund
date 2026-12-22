const STEPS = [
  {
    title: 'Donezi în ETH',
    text: 'Banii intră în contractul campaniei, nu la creator. La prima donație primești un NFT Supporter.',
    tone: 'coral',
    icon: <path d="M12 3 18 12 12 15.5 6 12ZM6.5 15 12 18.2 17.5 15 12 21.5Z" />,
  },
  {
    title: 'Fondul comun completează',
    text: 'Campaniile din runda de matching primesc în plus o parte din fond, mai mare când au mulți donatori.',
    tone: 'yellow',
    icon: <path d="M12 5v14M5 12h14" />,
  },
  {
    title: 'Votezi etapele',
    text: 'După avans, creatorul publică o dovadă, iar donatorii votează dacă primește tranșa următoare.',
    tone: 'blue',
    icon: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  },
  {
    title: 'Ești protejat',
    text: 'Dacă ținta nu e atinsă, îți recuperezi toată donația. Dacă proiectul e oprit, partea ta din ce a rămas.',
    tone: 'green',
    icon: <path d="M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2" />,
  },
]

/** The path of a donation, in four steps, for visitors who see the platform for the first time. */
export default function HowItWorks() {
  return (
    <section className="how">
      <h2>Ce se întâmplă cu banii tăi</h2>
      <ol className="how__steps">
        {STEPS.map((step) => (
          <li key={step.title} className="how__step">
            <span className={`how__icon how__icon--${step.tone}`} aria-hidden="true">
              <svg viewBox="0 0 24 24">{step.icon}</svg>
            </span>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
