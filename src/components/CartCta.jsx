import { ShoppingCart, ChevronRight } from 'lucide-react'
export default function CartCta({ count, onClick }) {
  return (
    <div className="container cta">
      <button onClick={onClick} className="btn btn--yellow btn--block"><ShoppingCart size={30} /> Ver meu carrinho{count > 0 && ` (${count})`} <ChevronRight size={24} /></button>
    </div>
  )
}
