import { ListChecks, ShoppingCart, CircleCheck } from 'lucide-react'
import SectionTitle from './SectionTitle.jsx'
const steps = [[ListChecks, 'Escolha seus produtos'], [ShoppingCart, 'Adicione ao carrinho'], [CircleCheck, 'Finalize seu pedido']]
export default function HowItWorks() {
  return (
    <section className="how" id="como-funciona">
      <div className="container">
        <SectionTitle bars={false}>Como funciona?</SectionTitle>
        <ol className="steps">
          {steps.map(([Icon, t], i) => (
            <li key={t}>
              <span className="num">{i + 1}</span>
              <Icon size={52} strokeWidth={1.4} />
              <p>{t}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
