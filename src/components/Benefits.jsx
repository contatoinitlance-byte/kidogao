import { Pizza, ChefHat, Heart } from 'lucide-react'
const items = [[Pizza, 'Sabor incrível'], [ChefHat, 'Qualidade sempre'], [Heart, 'Feito com carinho']]
export default function Benefits() {
  return (
    <section className="benefits">
      <ul className="container benefits__list">
        {items.map(([Icon, t]) => (
          <li key={t}><Icon size={42} strokeWidth={1.5} /><span>{t}</span></li>
        ))}
      </ul>
    </section>
  )
}
