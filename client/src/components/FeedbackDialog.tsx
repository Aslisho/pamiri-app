import { useState } from "react";
import { MessageSquareHeart, CheckCircle, Bug, Lightbulb, BookOpen } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiRequest } from "@/lib/queryClient";
import { currentPage } from "@/lib/monitor";

type FeedbackType = "problem" | "idea" | "word";

/**
 * "Report a problem / send an idea" button with its form. Goes to the owner at once.
 * variant "link": a quiet text link (login page: "Can't sign in? Write to us").
 */
export function FeedbackButton({
  className = "",
  variant = "button",
}: { className?: string; variant?: "button" | "link" }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<FeedbackType>("problem");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setType("problem");
    setMessage("");
    setContact("");
    setDone(false);
    setError(null);
  };

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await apiRequest("POST", "/api/feedback", { type, message: message.trim(), contact: contact.trim(), page: currentPage() });
      setDone(true);
    } catch (e: any) {
      const text = String(e?.message || "");
      setError(text.replace(/^\d{3}:\s*/, "") || t("feedback.error"));
    } finally {
      setSending(false);
    }
  };

  const types: { id: FeedbackType; label: string; icon: typeof Bug }[] = [
    { id: "problem", label: t("feedback.typeProblem"), icon: Bug },
    { id: "idea", label: t("feedback.typeIdea"), icon: Lightbulb },
    { id: "word", label: t("feedback.typeWord"), icon: BookOpen },
  ];

  return (
    <>
      {variant === "link" ? (
        <button
          type="button"
          className={`w-full flex items-center justify-center gap-2 text-base font-bold text-foreground rounded-2xl border-2 border-border bg-card/70 hover:bg-card h-12 ${className}`}
          onClick={() => { reset(); setOpen(true); }}
          data-testid="button-feedback-login"
        >
          <MessageSquareHeart size={18} className="text-primary" />
          {t("feedback.loginHelp")}
        </button>
      ) : (
        <Button
          variant="outline"
          className={`w-full gap-2 ${className}`}
          onClick={() => { reset(); setOpen(true); }}
          data-testid="button-feedback"
        >
          <MessageSquareHeart size={16} className="text-primary" />
          {t("feedback.button")}
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("feedback.title")}</DialogTitle>
            <DialogDescription>{t("feedback.subtitle")}</DialogDescription>
          </DialogHeader>

          {done ? (
            <div className="py-6 text-center space-y-3" data-testid="feedback-done">
              <CheckCircle size={32} className="mx-auto text-primary" />
              <p className="text-sm">{t("feedback.thanks")}</p>
              <Button className="w-full" onClick={() => setOpen(false)}>OK</Button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex gap-1 bg-muted rounded-lg p-1">
                {types.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setType(it.id)}
                    className={`flex-1 flex items-center justify-center gap-1 py-2 px-2 rounded-md text-xs font-medium transition-colors ${
                      type === it.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
                    }`}
                    data-testid={`feedback-type-${it.id}`}
                  >
                    <it.icon size={13} />
                    {it.label}
                  </button>
                ))}
              </div>
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t("feedback.placeholder")}
                maxLength={2000}
                rows={5}
                data-testid="input-feedback-message"
              />
              <Input
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder={t("feedback.contact")}
                maxLength={200}
                className="h-10"
                data-testid="input-feedback-contact"
              />
              {error && <p className="text-destructive text-xs">{error}</p>}
              <Button
                className="w-full"
                disabled={message.trim().length < 3 || sending}
                onClick={send}
                data-testid="button-feedback-send"
              >
                {sending ? "…" : t("feedback.send")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
