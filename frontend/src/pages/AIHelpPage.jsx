import React, { useState, useRef, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { sendAIMessage, warmUpAI } from "../api";

// GFM adds tables, task lists and strikethrough. Raw HTML stays disabled (no rehype-raw),
// and react-markdown's default URL sanitizer still blocks javascript: links.
const MARKDOWN_PLUGINS = [remarkGfm];
const MARKDOWN_COMPONENTS = {
  a: ({ node: _node, ...props }) => (
    <a {...props} target="_blank" rel="noopener noreferrer" />
  ),
  table: ({ node: _node, ...props }) => (
    <div className="ai-md-table-wrap">
      <table {...props} />
    </div>
  ),
};

const AIHelpPage = () => {
  const [chat, setChat] = useState(() => {
    try {
      const saved = localStorage.getItem("sahyog_ai_chat");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const chatEndRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat, loading]);

  useEffect(() => {
    localStorage.setItem("sahyog_ai_chat", JSON.stringify(chat));
  }, [chat]);

  useEffect(() => {
    warmUpAI().catch(() => {});
  }, []);

  const sendMessage = async () => {
    if (!message.trim()) return;

    const userMessage = message.trim();

    setChat((prev) => [...prev, { sender: "user", text: userMessage }]);
    setMessage("");
    setLoading(true);

    try {
      const history = chat
        .filter((item) => item.sender === "user" && typeof item.text === "string")
        .slice(-6)
        .map((item) => item.text.slice(0, 1000));
      const data = await sendAIMessage(userMessage, history);

      setChat((prev) => [
        ...prev,
        { sender: "ai", text: data.reply || "I could not generate a reply." },
      ]);
    } catch {
      setChat((prev) => [
        ...prev,
        {
          sender: "ai",
          text: "⚠️ I could not connect right now. Please try again later.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleClearChat = () => {
    setChat([]);
    localStorage.removeItem("sahyog_ai_chat");
  };

  return (
    <div className="ai-buddy-page">
      <section className="ai-buddy-card">
        <div className="ai-buddy-header">
          <div className="ai-buddy-title">
            <div className="ai-buddy-icon">🤖</div>

            <div>
              <span>Online Guidance</span>
              <h1>SAHYOG AI Buddy</h1>
              <p>
                Ask about study planning, academic stress, hostel adjustment,
                coding doubts, or general college guidance.
              </p>
            </div>
          </div>

          {chat.length > 0 && (
            <button className="ai-clear-btn" onClick={handleClearChat}>
              Clear Chat
            </button>
          )}
        </div>

        <div className="ai-chat-window">
          {chat.length === 0 ? (
            <div className="ai-empty">
              <h3>How can I help?</h3>
              <p>Type your doubt or concern below. Keep it simple and clear.</p>
            </div>
          ) : (
            chat.map((msg, index) => (
              <div key={index} className={`ai-msg-row ${msg.sender}`}>
                <div className="ai-msg-avatar">
                  {msg.sender === "user" ? "👤" : "🤖"}
                </div>

                <div className="ai-msg-bubble ai-markdown">
                  <ReactMarkdown
                    remarkPlugins={MARKDOWN_PLUGINS}
                    components={MARKDOWN_COMPONENTS}
                  >
                    {msg.text}
                  </ReactMarkdown>
                </div>
              </div>
            ))
          )}

          {loading && (
            <div className="ai-msg-row ai">
              <div className="ai-msg-avatar">🤖</div>
              <div className="ai-msg-bubble">Typing...</div>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        <div className="ai-input-bar">
          <textarea
            placeholder="Type your message..."
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            rows="1"
          />

          <button className="ai-send-btn" onClick={sendMessage} disabled={loading}>
            Send
          </button>
        </div>
      </section>
    </div>
  );
};

export default AIHelpPage;