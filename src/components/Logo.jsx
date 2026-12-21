export default function Logo({ size = 'md', tagline = true }) {
  return (
    <div className={`logo logo--${size}`}>
      <svg className="logo__crown" viewBox="0 0 80 44" aria-hidden="true">
        <path d="M6 38 L10 10 L27 24 L40 4 L53 24 L70 10 L74 38 Z" fill="none" stroke="#F9B700" strokeWidth="4" strokeLinejoin="round" />
      </svg>
      <span className="logo__name script">Kidogão</span>
      <span className="logo__swoosh" />
      {tagline && <span className="logo__tag">RESTAURANTE E LANCHONETE</span>}
    </div>
  )
}
