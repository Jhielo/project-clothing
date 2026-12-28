import front from './assets/jacket-front.webp';
import back from './assets/jacket-back.webp';
import type { ColorId } from './data';

// Colour stops from the darkest to the brightest pixel of the original black jacket.
const AT = [0, 0.06, 0.18, 0.5, 1];
const TINTS: Record<Exclude<ColorId, 'black'>, string[]> = {
  grey: ['#2e3034', '#6c6f75', '#8b8e94', '#bfc2c7', '#ffffff'],
  white: ['#8f8c85', '#dcd9d2', '#f1eee8', '#bdbab3', '#5e5c57'],
  red: ['#4a0d06', '#94210f', '#c33a24', '#e08a7a', '#fff0ea'],
};

function table(stops: string[], channel: number) {
  const v = stops.map((hex) => parseInt(hex.slice(1 + channel * 2, 3 + channel * 2), 16) / 255);
  return Array.from({ length: 33 }, (_, i) => {
    const x = i / 32;
    const k = Math.max(AT.findIndex((a) => a >= x), 1);
    return (v[k - 1] + ((v[k] - v[k - 1]) * (x - AT[k - 1])) / (AT[k] - AT[k - 1])).toFixed(3);
  }).join(' ');
}

type Props = { show: boolean; turned: boolean; close: boolean; detail: boolean; color: ColorId };

export default function Photo({ show, turned, close, detail, color }: Props) {
  const tint = color === 'black' ? undefined : { filter: `url(#tint-${color})` };
  const size = detail ? 'detail' : close ? 'close' : '';
  return (
    <div className={show ? 'photo' : 'photo gone'}>
      <svg width="0" height="0" aria-hidden>
        {Object.entries(TINTS).map(([id, stops]) => (
          <filter key={id} id={`tint-${id}`} colorInterpolationFilters="sRGB">
            <feColorMatrix type="saturate" values="0" />
            <feComponentTransfer>
              <feFuncR type="table" tableValues={table(stops, 0)} />
              <feFuncG type="table" tableValues={table(stops, 1)} />
              <feFuncB type="table" tableValues={table(stops, 2)} />
            </feComponentTransfer>
          </filter>
        ))}
      </svg>
      <div className={`stand ${size}`}>
        <div className={turned ? 'card turned' : 'card'}>
          <div className="face"><img src={front} alt="BLACKROSE Tech Jacket, front" style={tint} /></div>
          <div className="face rear"><img src={back} alt="BLACKROSE Tech Jacket, back" style={tint} /></div>
        </div>
      </div>
    </div>
  );
}
