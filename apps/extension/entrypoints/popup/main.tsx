import { createRoot } from 'react-dom/client';
import { followSystemColorMode } from '../../lib/colormode';
import { App } from './App';
import './popup.css';

// 弹窗配色跟随系统（popup.css 内含 light/dark 两套变量）
followSystemColorMode();

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
