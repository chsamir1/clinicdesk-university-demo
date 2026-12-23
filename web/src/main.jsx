import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { App } from './App.jsx';
import './styles/index.css';
import './styles/teacher-demo.css';
import './styles/clinic-editorial.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => count < 1 && !(error?.status >= 400 && error?.status < 500),
      refetchOnWindowFocus: false,
      staleTime: 15000,
    },
  },
});

// A data router lets the Doctor Panel warn before leaving unsaved notes (E-R10).
const router = createBrowserRouter([{ path: '*', element: <App /> }]);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
