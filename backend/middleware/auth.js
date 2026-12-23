import jwt from "jsonwebtoken";

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  // 1. Make sure the Authorization header was sent
  if (typeof authHeader !== "string" || authHeader.trim() === "") {
    return res.status(401).json({
      error: "Authorization header missing",
    });
  }

  // 2. Expect format: "Bearer <token>"
  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer" || parts[1].trim() === "") {
    return res.status(401).json({
      error: "Invalid Authorization format. Expected: Bearer <token>",
    });
  }

  const token = parts[1];

  // 3. Verify token signature and expiry using JWT_SECRET
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // 4. Attach verified user info to req so the next route handler can use it
    req.user = {
      userId: decoded.userId,
      username: decoded.username,
    };

    return next();
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({
        error: "Token has expired. Please log in again",
      });
    }

    return res.status(401).json({
      error: "Invalid token",
    });
  }
}

export default requireAuth;