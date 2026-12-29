import { BrowserRouter, Route, Routes } from "react-router-dom";
import { lazy } from "react";
import Deferred from "./components/common/Deferred.jsx";
import "./styles/sharing.css";
import { AuthProvider } from "./context/AuthContext.jsx";
import { ConversationProvider } from "./context/ConversationContext.jsx";
import { ThemeProvider } from "./context/ThemeContext.jsx";
import { ToastProvider } from "./context/ToastContext.jsx";
import AppRoutes from "./routes/AppRoutes.jsx";
import ToastViewport from "./components/common/ToastViewport.jsx";

const SharedPage = lazy(() => import("./pages/SharedPage.jsx"));

function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/share/:token?" element={<Deferred><SharedPage /></Deferred>} />
          <Route path="/*" element={
            <AuthProvider>
              <ConversationProvider>
                <ToastProvider>
                  <AppRoutes />
                  <ToastViewport />
                </ToastProvider>
              </ConversationProvider>
            </AuthProvider>
          } />
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
