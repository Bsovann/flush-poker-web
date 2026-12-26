const colors = {
  ruby: ['#ae3430', '#701e1b', '#ef6650'],
  jade: ['#157460', '#073d36', '#4eb593'],
  gold: ['#d09836', '#8b531c', '#ffe099'],
}

function Chips({
  x,
  y,
  count,
  color,
}: {
  x: number
  y: number
  count: number
  color: keyof typeof colors
}) {
  const [base, shade, light] = colors[color]
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse rx="48" ry="20" cy="8" fill="#001a12" opacity=".7" filter="url(#blur)" />
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(0 ${-i * 8})`}>
          <rect x="-42" y="-1" width="84" height="10" rx="3" fill={shade} />
          <ellipse cy="7" rx="42" ry="18" fill={shade} stroke="#091c19" strokeWidth="1.2" />
          <ellipse cy="4" rx="42" ry="18" fill={base} />
          <path d="M-41 2v7l5 5V6 M-24 13v8l10 2v-8 M8 16v8l11-2v-8 M34 7v9l6-5V3" fill="#dbcdaa" />
          <ellipse rx="42" ry="18" fill={base} stroke={light} strokeWidth="1.4" />
          <ellipse rx="42" ry="18" fill="url(#shine)" />
        </g>
      ))}
      <g transform={`translate(0 ${-(count - 1) * 8}) scale(1 .4286)`}>
        {Array.from({ length: 12 }, (_, i) => (
          <path
            transform={`rotate(${i * 30 + 12})`}
            key={i}
            d="M-5 -41H5L4 -30H-4Z"
            fill="#fff4d3"
          />
        ))}
        <circle r="29" fill={shade} stroke={light} strokeWidth="2" />
        <circle r="25" fill={base} stroke="#fff4d3" strokeWidth="2" strokeDasharray="3 4" />
        <use href="#spade" fill="#fff4d3" transform="scale(.9)" />
      </g>
    </g>
  )
}

export function CardFan() {
  return (
    <svg className="cards" viewBox="0 0 500 296" aria-hidden="true">
      <defs>
        <linearGradient id="paper" x2=".2" y2="1">
          <stop stopColor="#fffef5" />
          <stop offset=".48" stopColor="#faf3de" />
          <stop offset="1" stopColor="#d9c9a4" />
        </linearGradient>
        <linearGradient id="shine">
          <stop stopColor="#fff" stopOpacity=".05" />
          <stop offset=".42" stopColor="#fff" stopOpacity=".3" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id="blur" x="-.5" y="-.5" width="2" height="2">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <filter id="shadow" x="-.5" y="-.5" width="2" height="2">
          <feDropShadow dx="-4" dy="4" stdDeviation="4" floodColor="#122419" floodOpacity=".48" />
        </filter>
        <path
          id="spade"
          d="M0-18C-5-10-16-6-16 3C-16 12-6 15-2 7Q-2 14-7 17H7Q2 14 2 7C6 15 16 12 16 3C16-6 5-10 0-18Z"
        />
        <path id="spark" d="M0-17Q1-1 12 0Q1 1 0 17Q-1 1-12 0Q-1-1 0-17Z" fill="#f5ce80" />
        <g id="corner">
          <text y="9">A</text>
          <use href="#spade" transform="translate(0 24) scale(.47)" />
        </g>
      </defs>
      <ellipse rx="194" ry="30" cx="253" cy="241" fill="#00120e" opacity=".7" filter="url(#blur)" />
      {['10', 'J', 'Q', 'K', 'A'].map((rank, index) => (
        <g key={rank} filter="url(#shadow)" transform={`rotate(${(index - 2) * 15} 250 354)`}>
          <rect
            x="178"
            y="20"
            width="144"
            height="203"
            rx="11"
            fill="url(#paper)"
            stroke="#f4ead1"
            strokeWidth="2"
          />
          <rect x="184" y="26" width="132" height="191" rx="7" fill="none" stroke="#c6ac76" />
          <text x="205" y="59">
            {rank}
          </text>
          <use href="#spade" transform="translate(205 75) scale(.5)" />
          {rank === 'A' ? (
            <>
              <use href="#corner" transform="translate(297 194) rotate(180)" />
              <use href="#spade" transform="translate(250 122) scale(2.54)" />
              <use
                href="#spade"
                transform="translate(250 122) scale(2.23)"
                stroke="#d2b375"
                fill="none"
                strokeWidth=".45"
              />
              <use href="#spark" x="250" y="120" />
            </>
          ) : (
            <path d="M213 184V86L247 49 285 86V184Z" fill="#0a3c32" opacity=".9" />
          )}
        </g>
      ))}
      <Chips x={95} y={224} color="ruby" count={6} />
      <Chips x={153} y={250} color="gold" count={3} />
      <Chips x={393} y={235} color="jade" count={4} />
      <Chips x={342} y={258} color="ruby" count={1} />
      <use href="#spark" x="51" y="63" />
      <use href="#spark" transform="translate(78 40) scale(.47)" />
      <use href="#spark" x="433" y="46" />
      <use href="#spark" transform="translate(454 75) scale(.56)" />
    </svg>
  )
}
