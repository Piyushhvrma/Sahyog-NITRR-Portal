import { apiRequest } from "./client";

export const sendAIMessage = (message, history = []) => {
  return apiRequest("/api/ai/chat", {
    method: "POST",
    body: { message, history },
  });
};

// Wakes the college knowledge service while the student is typing; failures are ignored.
export const warmUpAI = () => {
  return apiRequest("/api/ai/warmup", { method: "POST" });
};

export const likeEvent = (eventId) => {
  return apiRequest(`/api/events/like/${eventId}`, {
    method: "PUT",
  });
};