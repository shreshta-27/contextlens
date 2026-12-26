export const initial = {
  query: "What are the API rate limits for Atlas?",
  role: "Engineering",
  age: "0",
};
export const emptyAccess = {
  type: "public",
  login_url: "",
  username: "",
  password: "",
  cookie: "",
};
export const formatDate = (s) =>
  new Date(s + "T00:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export const readHistory = () => {
  try {
    return JSON.parse(localStorage.getItem("lens.history")) || [];
  } catch {
    return [];
  }
};
