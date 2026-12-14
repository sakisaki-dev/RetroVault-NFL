import './warroomArt.css';

/** The cabinet art: three sealed lockers, the middle one claimed, its number plate lit in the mode colour. */
const WarRoomArt = () => (
  <div className="ma-wr" aria-hidden="true">
    {['04', '07', '11'].map((n, i) => (
      <span key={n} className={i === 1 ? 'ma-wr-l mine' : 'ma-wr-l'}>
        <i />
        <b>{n}</b>
      </span>
    ))}
  </div>
);

export default WarRoomArt;
