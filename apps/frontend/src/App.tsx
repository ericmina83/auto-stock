import { Route, Routes } from 'react-router-dom';
import DashboardPage from './DashboardPage';
import DividendYieldPage from './DividendYieldPage';
import FundamentalsPage from './FundamentalsPage';
import HoldingsPage from './HoldingsPage';
import SupportPage from './SupportPage';
import Layout from './Layout';
import TagsPage from './TagsPage';
import './App.css';

function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="dividend-yield" element={<DividendYieldPage />} />
        <Route path="fundamentals" element={<FundamentalsPage />} />
        <Route path="support" element={<SupportPage />} />
        <Route path="holdings" element={<HoldingsPage />} />
        <Route path="tags" element={<TagsPage />} />
      </Route>
    </Routes>
  );
}

export default App;
