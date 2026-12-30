import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';
import AuthContext from '../../src/context/AuthContext';
import CountryContext from '../../src/context/CountryContext';
import AdminOnboardingSequences from '../../src/pages/AdminOnboardingSequences';
import OnboardingChecklistCard from '../../src/components/OnboardingChecklistCard';
import '../../src/index.css';

const buyerA = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', token: 'buyer-a', role: 'user' };
const buyerB = { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', token: 'buyer-b', role: 'user' };

function Fixture() {
  const [user, setUser] = useState(buyerA);
  const location = useLocation();
  if (location.search.includes('admin')) return <CountryContext.Provider value={{ countries: [] }}><AdminOnboardingSequences /></CountryContext.Provider>;
  return (
    <AuthContext.Provider value={{ user }}>
      <button onClick={() => {
        localStorage.setItem('qm_token', buyerB.token);
        setUser(buyerB);
      }}>Changer de compte</button>
      <output data-testid="destination">{location.pathname}</output>
      <main className="p-3"><OnboardingChecklistCard /></main>
    </AuthContext.Provider>
  );
}
localStorage.setItem('qm_token', buyerA.token);
createRoot(document.getElementById('root')).render(<BrowserRouter><Fixture /></BrowserRouter>);
