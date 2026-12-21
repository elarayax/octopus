import { Button } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';

export function VoiceFriendMenu({ code, name, onRequest, contextTarget }) {
  if (!/^[A-Z0-9]{6}$/.test(code ?? '') || !onRequest) return null;

  return (
    <AnchoredPopover label={`Opciones de ${name}`} contextTarget={contextTarget}>
      {(close) => <Button size="sm" onClick={() => {
        close();
        void onRequest(code, name);
      }}>Agregar amigo</Button>}
    </AnchoredPopover>
  );
}
