/** "Today, 3:20 PM" */
export const ago = (t: number) => {
  const d = new Date(t), days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000), time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(days > 300 ? { year: "numeric" } : {}) })}, ${time}`;
};
