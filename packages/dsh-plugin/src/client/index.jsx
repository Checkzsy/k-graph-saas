import React from 'react';
import { KGraphWorkbench } from './components/KGraphWorkbench.jsx';

const PANEL_ID = 'kgraph-studio';
const RIGHT_TAB_ID = '@k-graph-saas/dsh-plugin';
const RIGHT_TAB_KIND = 'kgraph';

function KGraphMark({ size = 16, className }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <circle cx="6.5" cy="5.5" r="2.3" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="6.5" cy="18.5" r="2.3" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="17.5" cy="6.5" r="2.3" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="17.5" cy="17.5" r="2.3" stroke="currentColor" strokeWidth="1.8" />
      <path d="M6.5 7.8V16.2M8.4 12L15.6 7.8M8.4 12L15.6 16.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function SidebarPanelIcon({ size = 16 }) {
  return <KGraphMark size={size} />;
}

function KGraphMainPage({ startChat }) {
  return <KGraphWorkbench compact={false} onSendToChat={startChat} />;
}

function KGraphSidebarTab({ startChat }) {
  return <KGraphWorkbench compact onSendToChat={startChat} />;
}

function KGraphSidebarTabTitle() {
  return (
    <>
      <KGraphMark size={14} className="kg-tab-icon" />
      <span>知识图谱</span>
    </>
  );
}

export const inject = ['slots'];

/**
 * Browser Cordis entry for `@k-graph-saas/dsh-plugin`.
 * Registers:
 * 1. Global left-sidebar panel (`sidebar.panellist` + `main`) for full-canvas K-Graph Studio.
 * 2. Dockable right-sidebar session tab (`sidebarRightTabs` + `sidebar.right.pane.tab`)
 *    so users can inspect entities, paths, and 3D snapshots side-by-side with any dsh chat.
 */
export function apply(ctx) {
  const startChat = (prompt) => {
    const workspace = ctx.get?.('uiWorkspace');
    if (workspace && typeof workspace.startSession === 'function') {
      workspace.startSession(undefined, { prompt, whenDraftExists: 'append' });
    }
  };

  ctx.effect(
    () =>
      ctx.slots.inject('main', () =>
        ctx.slots.register(
          {
            name: 'main',
            key: PANEL_ID,
            inject: () => ({ startChat }),
          },
          KGraphMainPage,
        ),
      ),
    'k-graph-saas: main panel',
  );

  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 25,
            label: () => '知识图谱',
          },
          SidebarPanelIcon,
        ),
      ),
    'k-graph-saas: sidebar nav entry',
  );

  ctx.inject(['sidebarRightTabs'], (scope) => {
    scope.effect(
      () =>
        scope.sidebarRightTabs.register({
          id: RIGHT_TAB_ID,
          kind: RIGHT_TAB_KIND,
          multiple: false,
          priority: 'builtin',
          title: () => '知识图谱',
          guide: [
            {
              id: 'open-kgraph',
              order: 45,
              title: () => '知识图谱与情报面板',
              description: () => '在对话右侧停靠查看 k-graph-saas 2D/3D 实体图谱、路径证据链与专题研究。',
              icon: KGraphMark,
            },
          ],
        }),
      'k-graph-saas: right sidebar tab definition',
    );

    scope.effect(
      () =>
        scope.slots.inject('sidebar.right.pane.tab', () =>
          scope.slots.register(
            {
              name: 'sidebar.right.pane.tab',
              key: RIGHT_TAB_ID,
              inject: () => ({ startChat }),
            },
            KGraphSidebarTab,
          ),
        ),
      'k-graph-saas: right sidebar tab body',
    );

    scope.effect(
      () =>
        scope.slots.inject('sidebar.right.pane.tab.title', () =>
          scope.slots.register(
            {
              name: 'sidebar.right.pane.tab.title',
              key: RIGHT_TAB_ID,
            },
            KGraphSidebarTabTitle,
          ),
        ),
      'k-graph-saas: right sidebar tab title',
    );
  });
}
