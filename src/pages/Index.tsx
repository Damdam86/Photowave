import { Button } from "@/components/ui/button";
import { NavLink } from "react-router-dom";
import { Camera, Sparkles, Zap, Shield } from "lucide-react";

const Index = () => {
  return (
    <main className="min-h-screen bg-gradient-to-br from-background via-background to-brand/5 overflow-hidden">
      <div className="absolute inset-0 bg-grid-pattern opacity-5"></div>
      
      {/* Hero Section */}
      <section className="relative flex items-center justify-center min-h-screen px-6">
        <div className="max-w-4xl text-center space-y-8 animate-fade-in">
          {/* Floating Logo */}
          <div className="flex justify-center mb-8">
            <div className="relative">
              <div className="w-24 h-24 bg-gradient-primary rounded-2xl flex items-center justify-center shadow-glow animate-float">
                <Camera className="h-12 w-12 text-brand-contrast" />
              </div>
              <div className="absolute -top-2 -right-2 w-6 h-6 bg-brand-accent rounded-full flex items-center justify-center animate-pulse">
                <Sparkles className="h-3 w-3 text-white" />
              </div>
            </div>
          </div>

          {/* Title */}
          <div className="space-y-4">
            <h1 className="text-6xl md:text-7xl font-bold tracking-tight">
              <span className="text-gradient-primary">PhotoBridge</span>
            </h1>
            <p className="text-xl md:text-2xl font-medium text-muted-foreground">
              Professional Photo Manager
            </p>
          </div>

          {/* Subtitle */}
          <p className="text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Import folders, browse fast, inspect metadata, and prepare batch operations — 
            <span className="text-brand font-medium"> all in your browser</span>
          </p>

          {/* CTA Button */}
          <div className="pt-8">
            <NavLink to="/library" aria-label="Open Library" className="inline-block">
              <Button 
                size="lg" 
                className="bg-gradient-primary hover:shadow-glow text-brand-contrast px-8 py-4 text-lg font-medium rounded-xl transform hover:scale-105 transition-all duration-300"
              >
                <Camera className="w-5 h-5 mr-2" />
                Open Library
              </Button>
            </NavLink>
          </div>

          {/* Features */}
          <div className="pt-16 grid md:grid-cols-3 gap-8 max-w-3xl mx-auto">
            <div className="modern-card p-6 text-center animate-scale-in" style={{ animationDelay: '0.2s' }}>
              <div className="w-12 h-12 bg-brand/10 rounded-lg flex items-center justify-center mx-auto mb-4">
                <Zap className="h-6 w-6 text-brand" />
              </div>
              <h3 className="font-semibold mb-2">Lightning Fast</h3>
              <p className="text-sm text-muted-foreground">
                Instant photo browsing with lazy loading
              </p>
            </div>

            <div className="modern-card p-6 text-center animate-scale-in" style={{ animationDelay: '0.4s' }}>
              <div className="w-12 h-12 bg-brand-accent/10 rounded-lg flex items-center justify-center mx-auto mb-4">
                <Sparkles className="h-6 w-6 text-brand-accent" />
              </div>
              <h3 className="font-semibold mb-2">AI-Powered</h3>
              <p className="text-sm text-muted-foreground">
                Face detection and smart metadata
              </p>
            </div>

            <div className="modern-card p-6 text-center animate-scale-in" style={{ animationDelay: '0.6s' }}>
              <div className="w-12 h-12 bg-brand-success/10 rounded-lg flex items-center justify-center mx-auto mb-4">
                <Shield className="h-6 w-6 text-brand-success" />
              </div>
              <h3 className="font-semibold mb-2">Privacy First</h3>
              <p className="text-sm text-muted-foreground">
                Everything runs locally in your browser
              </p>
            </div>
          </div>
        </div>

        {/* Decorative Elements */}
        <div className="absolute top-1/4 left-8 w-32 h-32 bg-brand/10 rounded-full blur-3xl animate-float"></div>
        <div className="absolute bottom-1/4 right-8 w-24 h-24 bg-brand-accent/10 rounded-full blur-2xl animate-float" style={{ animationDelay: '1s' }}></div>
      </section>
    </main>
  );
};

export default Index;