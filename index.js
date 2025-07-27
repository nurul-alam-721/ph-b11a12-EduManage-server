require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { MongoClient, ObjectId, ServerApiVersion } = require("mongodb");
const app = express();
const port = process.env.PORT || 3000;
const admin = require("firebase-admin");
const serviceAccount = require("./edumanage-firebase-admin-key.json");

app.use(cors());
app.use(express.json());


admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});


const verifyFBToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).send({ error: "Unauthorized access" });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.decoded = decoded;
    next();
  } catch (err) {
    return res.status(403).send({ error: "Forbidden: Invalid token" });
  }
};



const verifyAdmin = async(req, res, next)=>{
  const email = req.decoded.email;
  const query = {email};
  const user = await usersCollection.findOne(query);
  if(!user || user.role !== 'admin'){
    return res.status(403).send({message: 'unauthorized access'});
  }
  next();
}


const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.ljb3mts.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

let classesCollection;
let usersCollection;
let enrollementsCollection;

async function run() {
  try {
    await client.connect();
    const db = client.db("EduManageDB");
    usersCollection = db.collection("users");
    classesCollection = db.collection("classes");
    enrollementsCollection = db.collection("enrollments");
    console.log("MongoDB connected and collections ready");

    // Routes

    app.get("/", (req, res) => {
      res.send("EduManage Server is Running");
    });

    // Get all classes
    app.get("/classes", async (req, res) => {
      try {
        const classes = await classesCollection.find().toArray();
        res.json(classes);
      } catch (err) {
        res.status(500).json({ message: "Failed to fetch classes" });
      }
    });

    // Add new user
    app.post("/users", async (req, res) => {
  try {
    const { name, email, photoURL, role } = req.body;
    const existingUser = await usersCollection.findOne({ email });
    if (existingUser) {
      return res.status(409).json({ message: "User already exists" });
    }

    const result = await usersCollection.insertOne({
      name,
      email,
      photoURL,
      role,
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(500).json({ message: "Failed to create user" });
  }
});

    // Get all users
    app.get("/users", async (req, res) => {
      try {
        const users = await usersCollection.find().toArray();
        res.json(users);
      } catch (err) {
        res.status(500).json({ message: "Failed to fetch users" });
      }
    });

    // Get a user by email
    app.get("/users/:email", async (req, res) => {
      const email = req.params.email;
      try {
        const user = await usersCollection.findOne({ email });
        res.json(user);
      } catch (err) {
        res.status(500).json({ message: "Failed to fetch user" });
      }
    });

    // Update user role
    app.patch("/users/:id", async (req, res) => {
      const id = req.params.id;
      const { role } = req.body;
      try {
        const result = await usersCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { role } }
        );
        res.json(result);
      } catch (err) {
        res.status(500).json({ message: "Failed to update user role" });
      }
    });

    // Delete user
    app.delete("/users/:id", async (req, res) => {
      const id = req.params.id;
      try {
        const result = await usersCollection.deleteOne({ _id: new ObjectId(id) });
        res.json(result);
      } catch (err) {
        res.status(500).json({ message: "Failed to delete user" });
      }
    });

    // Dashboard summary route
app.get("/dashboard-summary", async (req, res) => {
  try {
    const usersCount = await usersCollection.estimatedDocumentCount();
    const classes = await classesCollection.find().toArray();
    const enrollementsCollection = classes.reduce((sum, cls) => sum + (cls.totalEnrolled || 0), 0);

    res.send({
      totalUsers: usersCount,
      totalClasses: classes.length,
      totalEnrollments: enrollementsCollection,
    });
  } catch (error) {
    console.error("Dashboard summary error:", error.message);
    res.status(500).send({ message: "Failed to fetch summary" });
  }
});



    // Start server after routes are ready
    app.listen(port, () => {
      console.log(`Server running on port ${port}`);
    });

  } catch (err) {
    console.error(err);
  }
}

run().catch(console.dir);
