import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import WidgetApp from './WidgetApp';

const isWidget = new URLSearchParams(window.location.search).has('widget');
if (isWidget) document.documentElement.classList.add('widget-mode');

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isWidget ? <WidgetApp /> : <App />}</StrictMode>,
);
