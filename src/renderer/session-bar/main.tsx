import React from 'react';
import ReactDOM from 'react-dom/client';
import type { BarState } from '../../shared/extensions';
import '../styles.css';
import { SessionBarPage } from './SessionBarPage';

const { chuteBar } = window as unknown as { chuteBar: { state(): Promise<BarState>; answer(yes: boolean): void } };

void chuteBar.state().then((state) => {
  ReactDOM.createRoot(document.getElementById('session-bar-root')!).render(<SessionBarPage state={state} answer={chuteBar.answer} />);
});
