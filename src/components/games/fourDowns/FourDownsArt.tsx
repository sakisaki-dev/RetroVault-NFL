import './fourDownsArt.css';

/** The cabinet art (ModeArt): a found huddle over a 4 x 3 field of tiles, three picked, and the down marker. */
const FourDownsArt = () => (
  <div className="ma-fd" aria-hidden="true">
    <span className="ma-fd-board">
      3rd <b>&amp;</b> 2
    </span>
    <span className="ma-fd-huddle" />
    <span className="ma-fd-grid">
      {Array.from({ length: 12 }, (_, i) => (
        <i key={i} className={i === 1 || i === 6 || i === 8 ? 'on' : undefined} />
      ))}
    </span>
  </div>
);

export default FourDownsArt;
