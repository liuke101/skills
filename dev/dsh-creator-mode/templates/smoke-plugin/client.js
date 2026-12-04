window.__ModuleLoader__.load({
  id: '@local/creator-mode-smoke',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    function SmokeBadge() {
      return h('div', {
        'data-creator-mode-smoke': '',
        style: {
          position: 'fixed',
          right: 16,
          bottom: 16,
          zIndex: 2147483000,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '5px 11px',
          borderRadius: 999,
          border: '1px solid rgba(59, 130, 246, 0.55)',
          background: 'rgba(59, 130, 246, 0.14)',
          color: 'currentColor',
          font: '12px/1.4 system-ui, sans-serif',
          opacity: 0.85,
          pointerEvents: 'none',
          userSelect: 'none',
        },
      },
      h('span', {
        'aria-hidden': true,
        style: { width: 8, height: 8, borderRadius: '50%', background: '#3b82f6' },
      }),
      'Creator mode smoke test');
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'creator-mode-smoke',
          order: 1000,
        }, SmokeBadge));
      },
    };
  },
});
