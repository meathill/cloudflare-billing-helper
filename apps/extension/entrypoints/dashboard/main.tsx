import { createRoot } from 'react-dom/client';
import '@cloudflare/kumo/styles/standalone';
import { followSystemColorMode } from '../../lib/colormode';
import { App } from './App';
import './dashboard.css';

// 暗色模式：<html data-mode> 跟随系统（Kumo 语义 token 按该属性切换）
followSystemColorMode();

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
