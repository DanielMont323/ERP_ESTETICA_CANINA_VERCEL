import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Products from './pages/Products';
import Sales from './pages/Sales';
import Purchases from './pages/Purchases';
import Customers from './pages/Customers';
import Puntos from './pages/Puntos';
import Anticipos from './pages/Anticipos';
import Pets from './pages/Pets';
import Services from './pages/Services';
import Suppliers from './pages/Suppliers';
import AccountsPayable from './pages/AccountsPayable';
import Costs from './pages/Costs';
import Reminders from './pages/Reminders';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import ProductCategories from './pages/ProductCategories';
import ServiceCategories from './pages/ServiceCategories';
import VaccinationCards from './pages/VaccinationCards';
import VaccinesCatalog from './pages/VaccinesCatalog';
import LowStockOrders from './pages/LowStockOrders';
import InventoryAdjustments from './pages/InventoryAdjustments';

// Protected Route component
const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-burgundy"></div>
      </div>
    );
  }
  
  if (!user) {
    return <Navigate to="/login" />;
  }
  
  return children;
};

// Public Route component (redirect if authenticated)
const PublicRoute = ({ children }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-burgundy"></div>
      </div>
    );
  }
  
  if (user) {
    return <Navigate to="/dashboard" />;
  }
  
  return children;
};

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Router>
          <div className="App">
            <Routes>
              {/* Public Routes */}
              <Route path="/login" element={
                <PublicRoute>
                  <Login />
                </PublicRoute>
              } />
              
              {/* Protected Routes */}
              <Route path="/" element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }>
                <Route index element={<Navigate to="/dashboard" />} />
                <Route path="dashboard" element={<Dashboard />} />
                <Route path="products" element={<Products />} />
                <Route path="product-categories" element={<ProductCategories />} />
                <Route path="sales" element={<Sales />} />
                <Route path="anticipos" element={<Anticipos />} />
                <Route path="purchases" element={<Purchases />} />
                <Route path="customers" element={<Customers />} />
                <Route path="puntos" element={<Puntos />} />
                <Route path="pets" element={<Pets />} />
                <Route path="vaccination-cards" element={<VaccinationCards />} />
                <Route path="vaccines-catalog" element={<VaccinesCatalog />} />
                <Route path="services" element={<Services />} />
                <Route path="service-categories" element={<ServiceCategories />} />
                <Route path="suppliers" element={<Suppliers />} />
                <Route path="accounts-payable" element={<AccountsPayable />} />
                <Route path="costs" element={<Costs />} />
                <Route path="reminders" element={<Reminders />} />
                <Route path="reports" element={<Reports />} />
                <Route path="settings" element={<Settings />} />
                <Route path="low-stock-orders" element={<LowStockOrders />} />
                <Route path="inventory-adjustments" element={<InventoryAdjustments />} />
              </Route>
              
              {/* Fallback */}
              <Route path="*" element={<Navigate to="/dashboard" />} />
            </Routes>
            
            {/* Toast notifications */}
            <Toaster
              position="top-right"
              toastOptions={{
                duration: 4000,
                style: {
                  background: 'var(--toast-bg, white)',
                  color: 'var(--toast-text, #1f2937)',
                  borderRadius: '0.75rem',
                  padding: '1rem',
                  boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
                  border: '1px solid var(--toast-border, #e5e7eb)',
                },
                success: {
                  duration: 3000,
                  iconTheme: {
                    primary: '#16a34a',
                    secondary: '#fff',
                  },
                  style: {
                    borderLeft: '4px solid #16a34a',
                  },
                },
                error: {
                  duration: 5000,
                  iconTheme: {
                    primary: '#dc2626',
                    secondary: '#fff',
                  },
                  style: {
                    borderLeft: '4px solid #dc2626',
                  },
                },
                loading: {
                  style: {
                    borderLeft: '4px solid #2563eb',
                  },
                },
              }}
            />
          </div>
        </Router>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
