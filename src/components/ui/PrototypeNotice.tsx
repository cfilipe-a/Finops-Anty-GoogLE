import { Info } from 'lucide-react'

interface PrototypeNoticeProps {
  id?: string
  message?: string
}

export function PrototypeNotice({
  id,
  message = 'Protótipo visual (Fase V0): nenhuma informação é gravada localmente ou enviada a banco de dados nesta etapa.',
}: PrototypeNoticeProps) {
  return (
    <div id={id} className="prototype-notice" role="status">
      <Info size={16} className="prototype-notice__icon" aria-hidden="true" />
      <span>{message}</span>
    </div>
  )
}
