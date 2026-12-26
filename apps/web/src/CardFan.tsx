export function CardFan() {
  return (
    <svg className="cards" viewBox="0 0 380 220" aria-hidden="true">
      <defs>
        <linearGradient id="paper" x2="0.2" y2="1">
          <stop stopColor="#fffdf4" />
          <stop offset="1" stopColor="#e8dab9" />
        </linearGradient>
        <path
          id="spade"
          d="M0-18C-5-10-16-6-16 3C-16 12-6 15-2 7Q-2 14-7 17H7Q2 14 2 7C6 15 16 12 16 3C16-6 5-10 0-18Z"
        />
        <path id="spark" d="M0-13Q1-1 10 0Q1 1 0 13Q-1 1-10 0Q-1-1 0-13Z" fill="#f2ce82" />
        <g id="corner">
          <text y="9">A</text>
          <use href="#spade" transform="translate(0 22) scale(.42)" />
        </g>
      </defs>
      {['10', 'J', 'Q', 'K', 'A'].map((rank, index) => (
        <g key={rank} transform={`rotate(${(index - 2) * 12.5} 190 292)`}>
          <rect x="135" y="24" width="110" height="154" rx="9" fill="url(#paper)" />
          <rect x="140" y="29" width="100" height="144" rx="6" fill="none" stroke="#c9ac71" />
          <text x="155" y="55">
            {rank}
          </text>
          <use href="#spade" transform="translate(155 68) scale(.42)" />
          {rank === 'A' && (
            <>
              <use href="#corner" transform="translate(225 156) rotate(180)" />
              <use href="#spade" transform="translate(190 101) scale(1.8)" />
              <use href="#spark" transform="translate(190 101) scale(.8)" />
            </>
          )}
        </g>
      ))}
      <use href="#spark" x="47" y="58" />
      <use href="#spark" x="326" y="40" />
      <use href="#spark" transform="translate(344 55) scale(.5)" />
    </svg>
  )
}
