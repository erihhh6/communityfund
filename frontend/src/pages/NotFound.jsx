import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <div className="empty">
      <h1>Pagina nu există</h1>
      <Link to="/">Înapoi la campanii</Link>
    </div>
  )
}
