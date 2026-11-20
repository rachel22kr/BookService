import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import ScrollThumb from './components/ScrollThumb.jsx';
import './styles.css';
createRoot(document.getElementById('root')).render(<React.StrictMode><App /><ScrollThumb /></React.StrictMode>);
