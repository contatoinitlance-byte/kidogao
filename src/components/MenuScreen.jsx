import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Heart, Plus, ShoppingCart } from 'lucide-react'
import { api } from '../api.js'
import { categories, brl } from '../data/menu.js'
import Benefits from './Benefits.jsx'

export default function MenuScreen({ activeCategory, onCategoryChange, onAdd, onCart, count }) {
  const [catalog, setCatalog] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [activeProduct, setActiveProduct] = useState(0)
  const trackRef = useRef(null)
  const category = categories.find((item) => item.id === activeCategory) || categories[1]
  const items = catalog.filter((product) => product.category === category.id)
  const heading = category.id === 'lanches' ? 'Nossos Lanches' : `Nossas ${category.label}`

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    api('/api/products')
      .then(({ products }) => {
        if (active) setCatalog(products)
      })
      .catch((requestError) => {
        if (active) setError(requestError.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [retry])

  useEffect(() => {
    setActiveProduct(0)
  }, [category.id])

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
            const Icon = item.icon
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
        {loading ? <p className="menu-products__state" role="status">Carregando cardápio…</p> : error ? (
          <div className="menu-products__state" role="alert">
            <p>{error}</p>
            <button className="btn btn--soft" onClick={() => setRetry((value) => value + 1)}>Tentar novamente</button>
          </div>
        ) : items.length === 0 ? <p className="menu-products__state">Não há produtos disponíveis nesta categoria.</p> : (
          <>
            <div className="menu-products__track" ref={trackRef} onScroll={updateActiveProduct} aria-live="polite">
              {items.map((product) => (
                <article className="menu-product" key={product.id}>
                  <div className="menu-product__photo">
                    <img src={category.img} alt="" />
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
            {items.length > 1 && (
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
            )}
          </>
        )}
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
          <ChevronRight size={27} />
        </button>
      </div>
    </div>
  )
}
