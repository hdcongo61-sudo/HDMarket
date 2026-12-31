import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter,Routes,Route } from 'react-router-dom';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import '../../src/index.css';
import AuthContext from '../../src/context/AuthContext';
import CountryContext from '../../src/context/CountryContext';
import AppSettingsContext from '../../src/context/AppSettingsContext';
import {NotificationContext} from '../../src/hooks/useUserNotifications';
import AdminLayout from '../../src/components/AdminLayout';
import AdminTaskCenter from '../../src/pages/AdminTaskCenter';
const user={id:'admin-one',role:'founder',token:'fixture-token'};
localStorage.setItem('qm_token',user.token);
const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
createRoot(document.getElementById('root')).render(
<QueryClientProvider client={client}>
<AuthContext.Provider value={{user}}>
<CountryContext.Provider value={{country:{id:'country-one'}}}>
<AppSettingsContext.Provider value={{t:(_,fallback)=>fallback,getRuntimeValue:(_,fallback)=>fallback,isFeatureEnabled:()=>true}}>
<NotificationContext.Provider value={{counts:{unreadCount:9},hasData:true}}>
<MemoryRouter initialEntries={['/admin/task-center']}>
 <Routes><Route path="/admin" element={<AdminLayout/>}><Route path="task-center" element={<AdminTaskCenter/>}/><Route path="products" element={<p>Annonce ciblée</p>}/></Route><Route path="/notifications" element={<p>Notifications</p>}/></Routes>
</MemoryRouter>
</NotificationContext.Provider></AppSettingsContext.Provider></CountryContext.Provider></AuthContext.Provider></QueryClientProvider>);
