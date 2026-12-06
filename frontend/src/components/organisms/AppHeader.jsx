export function AppHeader({ channel, code }) {
  const icono = channel?.icono || '🐙';
  return (
    <header className="app-header">
      <div className="app-header__identity">
        {icono.startsWith('data:image') ? (
          <img className="app-header__icon-img" src={icono} alt="" />
        ) : (
          <span className="app-header__icon" aria-hidden="true">{icono}</span>
        )}
        <div className="app-header__text">
          <div className="app-header__heading">
            <h1 className="app-header__title">{channel?.nombre || 'Chat P2P'}</h1>
            {code && <span className="app-header__code">{code}</span>}
          </div>
          {channel?.subtitulo && <p className="app-header__subtitle">{channel.subtitulo}</p>}
        </div>
      </div>
    </header>
  );
}
