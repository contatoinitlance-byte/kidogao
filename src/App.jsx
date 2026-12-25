import { useEffect, useState } from 'react'
import { api } from './api.js'
import Header from './components/Header.jsx'
import Hero from './components/Hero.jsx'
import Benefits from './components/Benefits.jsx'
import Categories from './components/Categories.jsx'
import HowItWorks from './components/HowItWorks.jsx'
import CartCta from './components/CartCta.jsx'
import CartPanel from './components/CartPanel.jsx'
import MenuScreen from './components/MenuScreen.jsx'
import CheckoutScreen from './components/CheckoutScreen.jsx'
import LoginScreen from './components/LoginScreen.jsx'
import AdminDashboard from './components/AdminDashboard.jsx'
import CourierDashboard from './components/CourierDashboard.jsx'
import OrderConfirmation from './components/OrderConfirmation.jsx'

export default function App() {
  const [cart, setCart] = useState({}) // id -> {product, qty}
  const [screen, setScreen] = useState('home')
  const [user, setUser] = useState(null)
  const [lastOrder, setLastOrder] = useState(null)
  const [sessionError, setSessionError] = useState('')
  const [activeCategory, setActiveCategory] = useState('lanches')
  const count = Object.values(cart).reduce((s, i) => s + i.qty, 0)
  useEffect(() => {
    let active = true
    api('/api/session')
      .then(({ user: restoredUser }) => {
        if (!active || !restoredUser) return
        setUser(restoredUser)
        setScreen(restoredUser.role === 'admin' ? 'admin' : 'courier')
      })
      .catch((error) => {
        if (active) setSessionError(error.message)
      })
    return () => { active = false }
  }, [])
  const add = (p) => setCart((c) => ({ ...c, [p.id]: { product: p, qty: (c[p.id]?.qty || 0) + 1 } }))
  const change = (id, d) => setCart((c) => {
    const qty = (c[id]?.qty || 0) + d
    const n = { ...c }
    if (qty <= 0) delete n[id]; else n[id] = { ...c[id], qty }
    return n
  })
  const openMenu = (category = 'lanches') => {
    setActiveCategory(category)
    setScreen('menu')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const openCart = () => {
    setScreen('cart')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const openCheckout = () => {
    setScreen('checkout')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const openLogin = () => {
    setScreen('login')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const goHome = () => {
    setScreen('home')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const handleAuthenticated = (authenticatedUser) => {
    setUser(authenticatedUser)
    setScreen(authenticatedUser.role === 'admin' ? 'admin' : 'courier')
  }
  const handleLogout = async () => {
    try {
      await api('/api/session', { method: 'DELETE' })
      setUser(null)
      goHome()
    } catch (error) {
      setSessionError(error.message)
    }
  }
  const handleOrderPlaced = (order) => {
    setLastOrder(order)
    setCart({})
    setScreen('confirmation')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (screen === 'admin' && user?.role === 'admin') return <AdminDashboard user={user} onLogout={handleLogout} />
  if (screen === 'courier' && user?.role === 'courier') return <CourierDashboard user={user} onLogout={handleLogout} />

  return (
    <>
      {screen !== 'confirmation' && <Header count={count} onHome={goHome} onMenu={() => openMenu()} onCart={openCart} />}
      <main>
        {sessionError && <p className="app-error container" role="alert">{sessionError}</p>}
        {screen === 'home' && (
          <>
            <Hero onMenu={() => openMenu()} onLogin={openLogin} />
            <Benefits />
            <Categories onSelect={openMenu} />
            <HowItWorks />
            <CartCta count={count} onClick={openCart} />
          </>
        )}
        {screen === 'menu' && (
          <MenuScreen
            activeCategory={activeCategory}
            onCategoryChange={setActiveCategory}
            onAdd={add}
            onCart={openCart}
            count={count}
          />
        )}
        {screen === 'cart' && <CartPanel cart={cart} onChange={change} onMenu={() => openMenu()} onCheckout={openCheckout} />}
        {screen === 'checkout' && <CheckoutScreen cart={cart} onChange={change} onBack={openCart} onPlaced={handleOrderPlaced} />}
        {screen === 'login' && <LoginScreen onBack={goHome} onAuthenticated={handleAuthenticated} />}
        {screen === 'confirmation' && lastOrder && <OrderConfirmation order={lastOrder} onHome={goHome} />}
      </main>
    </>
  )
}
