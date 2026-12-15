import './warroomArt.css';

/** The cabinet art: three sealed prospect cards on the big board, the middle one yours (a magnet, its band lit in the mode colour). */
const WarRoomArt = () => (
  <div className="ma-wr" aria-hidden="true">
    {['04', '07', '11'].map((n, i) => (
      <span key={n} className={i === 1 ? 'ma-wr-l mine' : 'ma-wr-l'}>
        <b>{n}</b>
        <i>?</i>
      </span>
    ))}
  </div>
);

export default WarRoomArt;
