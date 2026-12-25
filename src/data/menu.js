import bebidaImage from '../images/bebidas-option-land.png'
import hamburguerImage from '../images/hamburguer-option-land.png'
import pizzaImage from '../images/pizza-hero.png'
import { products } from './catalog.js'

export { products }

export const categories = [
  { id: 'pizzas', label: 'Pizzas', icon: 'Pizza', img: pizzaImage },
  { id: 'lanches', label: 'Lanches', icon: 'Sandwich', img: hamburguerImage },
  { id: 'bebidas', label: 'Bebidas', icon: 'CupSoda', img: bebidaImage },
]
export const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
