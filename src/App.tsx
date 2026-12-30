import { HashRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { Shell } from "@/components/Shell";
import { ElectronProvider } from "@/components/ElectronProvider";
import Dashboard from "@/pages/Dashboard";
import Library from "@/pages/Library";
import Albums from "./pages/Albums";
import FamilyPhotos from "./pages/FamilyPhotos";
import Family from "@/pages/Family";
import FamilyTodo from "@/pages/FamilyTodo";
import Timeline from "@/pages/Timeline";
import MapPage from "@/pages/Map";
import Tags from "@/pages/Tags";
import Tools from "@/pages/Tools";
import Preferences from "@/pages/Preferences";
import NotFound from "@/pages/NotFound";
import Faces from "@/pages/Faces";
import GeneArt from "@/pages/GeneArt";
import "./App.css";


const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ElectronProvider>
          <Shell>
              <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/library" element={<Library key="photos" />} />
                <Route path="/acts" element={<Library key="acts" acts />} />
                <Route path="/collections" element={<Albums />} />
                <Route path="/family" element={<Family />} />
                <Route path="/family/todo" element={<FamilyTodo />} />
                <Route path="/family/photos" element={<FamilyPhotos />} />
                <Route path="/faces" element={<Faces />} />
                <Route path="/geneart" element={<GeneArt />} />
                <Route path="/timeline" element={<Timeline />} />
                <Route path="/map" element={<MapPage />} />
                <Route path="/tags" element={<Tags />} />
                <Route path="/tools" element={<Tools />} />
                <Route path="/preferences" element={<Preferences />} />
                <Route path="/photos/bibliotheque" element={<Navigate to="/library" replace />} />
                <Route path="/genealogie/personnes" element={<Navigate to="/family" replace />} />
                {/* Legacy redirects */}
                <Route path="/metadata" element={<Tools />} />
                <Route path="/batch" element={<Tools />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
          </Shell>
          <Toaster position="bottom-right" />
        </ElectronProvider>
      </Router>
    </QueryClientProvider>
  );
}

export default App;
