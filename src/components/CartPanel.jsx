import { Minus, Plus } from 'lucide-react'
import { brl } from '../data/menu.js'
export default function CartPanel({ cart, onChange, onMenu }) {
  const items = Object.values(cart)
  const total = items.reduce((s, i) => s + i.product.price * i.qty, 0)
  return (
    <section className="cartpanel" id="carrinho">
      <div className="container">
        <h2 className="script">Seu pedido</h2>
        {items.length === 0 ? (
          <div className="cartpanel__empty">
            <p className="empty">Seu carrinho está vazio. Escolha algo no cardápio!</p>
            <button className="btn btn--yellow" onClick={onMenu}>Explorar cardápio</button>
          </div>
        ) : (
          <>
            <ul>
              {items.map(({ product, qty }) => (
                <li key={product.id}>
                  <span>{product.name}<small>{brl(product.price)}</small></span>
                  <div className="qty">
                    <button onClick={() => onChange(product.id, -1)} aria-label="Remover um"><Minus size={16} /></button>
                    <b>{qty}</b>
                    <button onClick={() => onChange(product.id, 1)} aria-label="Adicionar um"><Plus size={16} /></button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="total">Total <b>{brl(total)}</b></p>
            <button className="btn btn--yellow btn--block" onClick={() => alert('Pedido finalizado! Obrigado por escolher o Kidogão.')}>Finalizar pedido</button>
          </>
        )}
      </div>
    </section>
  )
}
