import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext.jsx";
import { ConversationProvider } from "./context/ConversationContext.jsx";
import { ThemeProvider } from "./context/ThemeContext.jsx";
import { ToastProvider } from "./context/ToastContext.jsx";
import AppRoutes from "./routes/AppRoutes.jsx";
import ToastViewport from "./components/common/ToastViewport.jsx";

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ConversationProvider>
          <ToastProvider>
            <BrowserRouter>
              <AppRoutes />
              <ToastViewport />
            </BrowserRouter>
          </ToastProvider>
        </ConversationProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
