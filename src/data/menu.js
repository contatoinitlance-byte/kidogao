import { CupSoda, Pizza, Sandwich } from 'lucide-react'
import bebidaImage from '../images/bebidas-option-land.webp'
import hamburguerImage from '../images/hamburguer-option-land.webp'
import pizzaImage from '../images/pizza-hero.webp'

export const categories = [
  { id: 'pizzas', label: 'Pizzas', icon: Pizza, img: pizzaImage },
  { id: 'lanches', label: 'Lanches', icon: Sandwich, img: hamburguerImage },
  { id: 'bebidas', label: 'Bebidas', icon: CupSoda, img: bebidaImage },
]
export const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
