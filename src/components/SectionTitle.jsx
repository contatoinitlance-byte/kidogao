export default function SectionTitle({ children, sub, bars = true }) {
  return (
    <div className="stitle">
      <h2 className="script">{bars && <span className="bar" />}{children}{bars && <span className="bar" />}</h2>
      {sub && <p>{sub}</p>}
    </div>
  )
}
