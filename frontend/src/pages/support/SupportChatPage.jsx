import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Bot, Send, ShieldCheck, Sparkles, User, Wrench } from 'lucide-react';
import { supportService } from '../../services/supportService';
import { useSessionOrders } from '../../hooks/useSessionOrders';
import { DELAY_LABELS } from '../../constants';
import { getErrorMessage, shortId } from '../../utils';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { Button } from '../../components/common/Button';

const QUICK_PROMPTS = [
  'Where is my order?',
  'How long will my order take?',
  'Why is my order late?',
  'Where is my delivery rider?',
];

export function SupportChatPage() {
  const [searchParams] = useSearchParams();
  const { orderIds } = useSessionOrders();
  const [orderId, setOrderId] = useState(() => searchParams.get('orderId') || orderIds[0] || '');
  const paramOrderId = searchParams.get('orderId');

  useEffect(() => {
    if (paramOrderId) {
      setOrderId(paramOrderId);
    }
  }, [paramOrderId]);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);

  const askMutation = useMutation({
    mutationFn: ({ q, id }) => supportService.ask({ question: q, orderId: id }),
    onSuccess: (data) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-ai`,
          role: 'assistant',
          text: data.answer,
          toolsUsed: data.toolsUsed || [],
          delayClassification: data.delayClassification || null,
          fallbackUsed: Boolean(data.fallbackUsed),
          fallbackReason: data.fallbackReason || null,
          model: data.model || null,
          orderId: data.orderId,
        },
      ]);
    },
    onError: (err) => {
      const msg = getErrorMessage(err, 'AI support request failed');
      toast.error(msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-err`,
          role: 'error',
          text: msg,
        },
      ]);
    },
  });

  const submitQuestion = (rawQuestion) => {
    const trimmedOrderId = orderId.trim();
    const trimmedQuestion = (rawQuestion ?? question).trim();

    if (!trimmedOrderId) {
      toast.error('Enter an authorized Order ID first.');
      return;
    }
    if (!trimmedQuestion) return;

    setMessages((prev) => [
      ...prev,
      { id: `${Date.now()}-user`, role: 'user', text: trimmedQuestion },
    ]);
    setQuestion('');
    askMutation.mutate({ q: trimmedQuestion, id: trimmedOrderId });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submitQuestion();
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
          <Sparkles className="h-3.5 w-3.5" /> Gemini Concierge
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          AI Customer Support Assistant
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Powered by Gemini tool calling over live backend order, timeline, GPS, and ETA tools (
          <code className="rounded bg-cream-200/70 px-1.5 py-0.5 font-mono text-xs text-ink-700">
            POST /api/support/ask
          </code>
          ).
        </p>
      </div>

      <Card>
        <CardHeader
          title="Target Order"
          subtitle="Backend strictly verifies order ownership before calling Gemini."
        />
        <CardBody className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              placeholder="Enter 24-character Order ID"
              aria-label="Order ID for AI support"
              className="flex-1 rounded-xl border border-cream-200 bg-cream-50/50 px-3.5 py-2.5 font-mono text-sm text-ink-900 placeholder:text-ink-400 focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
            />
          </div>
          {orderIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-medium text-ink-500">Quick pick:</span>
              {orderIds.slice(0, 5).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setOrderId(id)}
                  className={`rounded-full border px-3 py-0.5 font-mono transition ${
                    orderId === id
                      ? 'border-tomato-500 bg-tomato-50 text-tomato-700'
                      : 'border-cream-200 bg-white text-ink-600 hover:border-tomato-300 hover:text-ink-900'
                  }`}
                >
                  {shortId(id)}
                </button>
              ))}
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card className="flex flex-col">
        <CardHeader
          title="Conversation"
          subtitle="Session-only history • grounded strictly in verified backend tool outputs."
          action={
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5" /> Anti-Hallucination Active
            </span>
          }
        />

        <CardBody className="flex max-h-[480px] min-h-[300px] flex-col gap-4 overflow-y-auto bg-cream-50/70">
          {messages.length === 0 ? (
            <div className="m-auto max-w-md space-y-4 py-6 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-tomato-500 to-saffron-500 text-white shadow-warm">
                <Bot className="h-7 w-7" />
              </div>
              <div>
                <p className="font-display text-base font-bold text-ink-900">
                  How can I help with your order?
                </p>
                <p className="mt-1 text-xs text-ink-500">
                  Pick a prompt below or ask your own question. Answers are strictly backed by live
                  API data.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => submitQuestion(prompt)}
                    className="rounded-full border border-cream-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 shadow-card transition hover:-translate-y-0.5 hover:border-tomato-400 hover:text-tomato-600"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end gap-2.5">
                    <div className="max-w-[80%] rounded-2xl rounded-tr-sm bg-gradient-to-r from-tomato-600 to-tomato-500 px-4 py-2.5 text-sm text-white shadow-warm">
                      {msg.text}
                    </div>
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-900 text-cream-50">
                      <User className="h-4 w-4" />
                    </div>
                  </div>
                );
              }

              if (msg.role === 'error') {
                return (
                  <div
                    key={msg.id}
                    className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{msg.text}</span>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex items-start gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tomato-100 text-tomato-700">
                    <Bot className="h-4 w-4" />
                  </div>
                  <div className="max-w-[85%] space-y-2.5 rounded-2xl rounded-tl-sm border border-cream-200 bg-white px-4 py-3.5 text-sm text-ink-800 shadow-card">
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>

                    {msg.fallbackUsed ? (
                      <p className="inline-flex items-center gap-1 rounded-lg bg-saffron-50 px-2.5 py-1 text-[11px] font-semibold text-saffron-700 ring-1 ring-saffron-200">
                        <AlertTriangle className="h-3 w-3" /> Deterministic fallback (
                        {msg.fallbackReason})
                      </p>
                    ) : null}

                    {msg.delayClassification ? (
                      <div className="rounded-xl border border-cream-200 bg-cream-50 px-3.5 py-2.5 text-xs">
                        <span className="font-semibold text-ink-900">
                          Delay Classification:{' '}
                          {DELAY_LABELS[msg.delayClassification.category] ||
                            msg.delayClassification.category}
                        </span>
                        <p className="mt-0.5 text-ink-600">{msg.delayClassification.summary}</p>
                      </div>
                    ) : null}

                    {msg.toolsUsed?.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] text-ink-500">
                        <Wrench className="h-3 w-3" />
                        {msg.toolsUsed.map((tool) => (
                          <span
                            key={tool}
                            className="rounded-md bg-cream-100 px-1.5 py-0.5 font-mono text-ink-600"
                          >
                            {tool}
                          </span>
                        ))}
                        {msg.model ? <span className="ml-1 text-ink-400">• {msg.model}</span> : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}

          {askMutation.isPending ? (
            <div className="flex items-center gap-2 text-xs font-medium text-ink-500">
              <Bot className="h-4 w-4 animate-pulse text-tomato-600" />
              <span>Checking verified backend tools &amp; querying Gemini…</span>
            </div>
          ) : null}
        </CardBody>

        <div className="border-t border-cream-200 bg-white p-4">
          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask e.g. Where is my order?"
              disabled={askMutation.isPending}
              className="flex-1 rounded-xl border border-cream-200 bg-cream-50/50 px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-tomato-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-tomato-500/20"
            />
            <Button type="submit" loading={askMutation.isPending} disabled={!question.trim()}>
              <Send className="h-4 w-4" /> Send
            </Button>
          </form>
        </div>
      </Card>
    </div>
  );
}
