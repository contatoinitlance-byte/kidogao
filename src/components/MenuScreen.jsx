import { useRef, useState } from 'react'
import * as Icons from 'lucide-react'
import { Heart, Plus, ShoppingCart } from 'lucide-react'
import { categories, products, brl } from '../data/menu.js'
import Benefits from './Benefits.jsx'

export default function MenuScreen({ activeCategory, onCategoryChange, onAdd, onCart, count }) {
  const [activeProduct, setActiveProduct] = useState(0)
  const trackRef = useRef(null)
  const category = categories.find((item) => item.id === activeCategory) || categories[1]
  const items = products[category.id] || []
  const heading = category.id === 'lanches' ? 'Nossos Lanches' : `Nossas ${category.label}`

  const selectProduct = (index) => {
    const track = trackRef.current
    const card = track?.children[index]
    if (!track || !card) return
    track.scrollTo({
      left: card.offsetLeft - track.offsetLeft - (track.clientWidth - card.clientWidth) / 2,
      behavior: 'smooth',
    })
    setActiveProduct(index)
  }
  const updateActiveProduct = (event) => {
    const track = event.currentTarget
    const center = track.scrollLeft + track.clientWidth / 2
    let nearest = 0
    let distance = Number.POSITIVE_INFINITY
    Array.from(track.children).forEach((card, index) => {
      const cardCenter = card.offsetLeft - track.offsetLeft + card.clientWidth / 2
      const nextDistance = Math.abs(center - cardCenter)
      if (nextDistance < distance) {
        nearest = index
        distance = nextDistance
      }
    })
    setActiveProduct(nearest)
  }

  return (
    <div className="menu-screen">
      <header className="menu-screen__intro container">
        <span className="menu-screen__accent" aria-hidden="true" />
        <h1 className="script">{heading}</h1>
        <p>Escolha seu favorito!</p>
        <div className="menu-tabs" role="tablist" aria-label="Categorias do cardápio">
          {categories.map((item) => {
            const Icon = Icons[item.icon]
            const selected = item.id === category.id
            return (
              <button
                key={item.id}
                id={`tab-${item.id}`}
                className={`menu-tabs__item${selected ? ' is-selected' : ''}`}
                onClick={() => onCategoryChange(item.id)}
                role="tab"
                aria-selected={selected}
                aria-controls="menu-products"
              >
                <Icon size={22} strokeWidth={1.8} />
                {item.label}
              </button>
            )
          })}
        </div>
      </header>

      <section className="menu-products container" id="menu-products" role="tabpanel" aria-labelledby={`tab-${category.id}`}>
        <div className="menu-products__track" ref={trackRef} onScroll={updateActiveProduct} aria-live="polite">
          {items.map((product, index) => (
            <article className="menu-product" key={product.id}>
              <div className="menu-product__photo">
                {category.id === 'lanches' && index === 0 && <span className="menu-product__badge">Mais pedido 🔥</span>}
                <img src={category.img} alt={product.name} />
              </div>
              <div className="menu-product__details">
                <div>
                  <h2>{product.name}</h2>
                  <p>{product.description}</p>
                </div>
                <strong className="menu-product__price">{brl(product.price)}</strong>
                <button className="menu-product__add" onClick={() => onAdd(product)} aria-label={`Adicionar ${product.name} ao carrinho`}>
                  <Plus size={27} strokeWidth={2.5} />
                </button>
              </div>
            </article>
          ))}
        </div>
        <div className="menu-products__dots" aria-label="Navegar pelos produtos">
          {items.map((product, index) => (
            <button
              className={index === activeProduct ? 'is-current' : ''}
              key={product.id}
              onClick={() => selectProduct(index)}
              aria-label={`Ver ${product.name}`}
              aria-current={index === activeProduct ? 'true' : undefined}
            />
          ))}
        </div>
      </section>

      <div className="menu-screen__benefits">
        <div className="menu-screen__promise">
          <Benefits />
          <span className="menu-screen__heart"><Heart size={28} /> Feito com carinho</span>
        </div>
      </div>

      <div className="menu-cart-bar">
        <button className="menu-cart-bar__button" onClick={onCart}>
          <ShoppingCart size={28} />
          <strong>Ver carrinho</strong>
          <span className="menu-cart-bar__divider" />
          <span>{count} {count === 1 ? 'item' : 'itens'}</span>
          <Icons.ChevronRight size={27} />
        </button>
      </div>
    </div>
  )
}
