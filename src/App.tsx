import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import Landing from './pages/Landing';
import Projects from './pages/Projects';
import Editor from './pages/Editor';

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/edit/:id" element={<Editor />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}
