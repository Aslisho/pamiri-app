import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";
import { tr } from "@/lib/translations";

export default function NotFound() {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background">
      <Card className="w-full max-w-md mx-4">
        <CardContent className="pt-6">
          <div className="flex mb-4 gap-2">
            <AlertCircle className="h-8 w-8 text-destructive" />
            <h1 className="text-2xl font-bold">{tr("Страница не найдена", "Page not found")}</h1>
          </div>

          <p className="mt-4 text-sm text-muted-foreground">
            {tr("Запрашиваемая страница не существует.", "This page doesn't exist.")}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
