const express = require('express');
const cors = require('cors');
const supabase = require('./supabaseClient');
const yup = require('yup');
const multer = require('multer');

// Configure multer for memory storage
const upload = multer({ storage: multer.memoryStorage() });

// Helper to upload image to Supabase Storage
const uploadImageToSupabase = async (file) => {
  if (!file) return null;
  // Replace spaces with underscores and add timestamp to avoid collisions
  const safeName = file.originalname.replace(/\s+/g, '_');
  const fileName = `${Date.now()}_${safeName}`;
  
  const { data, error } = await supabase.storage
    .from('todo-images')
    .upload(fileName, file.buffer, {
      contentType: file.mimetype,
    });
    
  if (error) {
    throw new Error(`Image upload failed: ${error.message}`);
  }
  
  const { data: publicUrlData } = supabase.storage
    .from('todo-images')
    .getPublicUrl(fileName);
    
  return publicUrlData.publicUrl;
};

const todoSchema = yup.object({
  title: yup.string().required('Title is required'),
  description: yup.string().required('Description is required'),
  status: yup.string().required('Status is required'),
  statuscolor: yup.number().required('Status color is required'),
});

const app = express();
const PORT = process.env.PORT || 8000;

app.use(cors());
app.use(express.json());

// Middleware to extract user_email from Authorization header
const checkAuth = (req, res, next) => {
  const userEmail = req.headers.authorization;
  if (!userEmail) {
    return res.status(401).json({ error: 'Authorization header is required (user_email)' });
  }
  req.userEmail = userEmail;
  next();
};

app.use(checkAuth);

// 1. Get all active todos (isdeleted = false) for the user
app.get('/api/todos', async (req, res) => {
  const {data, error} = await supabase
    .from('todo')
    .select('*')
    .eq('user_email', req.userEmail)
    .eq('isdeleted', false)
    .order('id', {ascending: false});

  if (error) return res.status(500).json({error: error.message});
  res.json({data});
});

// 2. Get all deleted todos (isdeleted = true) for the user
app.get('/api/todos/deleted', async (req, res) => {
  const {data, error} = await supabase
    .from('todo')
    .select('*')
    .eq('user_email', req.userEmail)
    .eq('isdeleted', true)
    .order('id', {ascending: false});

  if (error) return res.status(500).json({error: error.message});
  res.json({data});
});

// 3. Get single todo by id for the user
app.get('/api/todos/:id', async (req, res) => {
  const {id} = req.params;
  const {data, error} = await supabase
    .from('todo')
    .select('*')
    .eq('id', id)
    .eq('user_email', req.userEmail)
    .single();

  if (error) return res.status(500).json({error: error.message});
  if (!data) return res.status(404).json({error: 'Todo not found'});
  res.json({data});
});

// 4. Create new todo for the user
app.post('/api/todos', upload.single('image'), async (req, res) => {
  try {
    const validatedData = await todoSchema.validate(req.body, {
      abortEarly: false,
    });
    const {title, description, status, statuscolor} = validatedData;

    let image_url = null;
    if (req.file) {
      image_url = await uploadImageToSupabase(req.file);
    }

    const {data, error} = await supabase
      .from('todo')
      .insert([{
        title, 
        description, 
        status, 
        statuscolor, 
        image_url,
        isdeleted: false,
        user_email: req.userEmail
      }])
      .select()
      .single();

    if (error) return res.status(500).json({error: error.message});
    res.status(201).json({data});
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({error: err.errors});
    }
    return res.status(500).json({error: err.message});
  }
});

// 5. Update existing todo
app.put('/api/todos/:id', upload.single('image'), async (req, res) => {
  const {id} = req.params;

  try {
    const validatedData = await todoSchema.validate(req.body, {
      abortEarly: false,
    });
    const {title, description, status, statuscolor} = validatedData;

    const updatePayload = {title, description, status, statuscolor};
    
    if (req.file) {
      updatePayload.image_url = await uploadImageToSupabase(req.file);
    }

    const {data, error} = await supabase
      .from('todo')
      .update(updatePayload)
      .eq('id', id)
      .eq('user_email', req.userEmail)
      .select()
      .single();

    if (error) return res.status(500).json({error: error.message});
    res.json({data});
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({error: err.errors});
    }
    return res.status(500).json({error: err.message});
  }
});

// 6. Soft delete todo (move to trash)
app.patch('/api/todos/:id/soft-delete', async (req, res) => {
  const {id} = req.params;

  const {data, error} = await supabase
    .from('todo')
    .update({isdeleted: true})
    .eq('id', id)
    .eq('user_email', req.userEmail)
    .select()
    .single();

  if (error) return res.status(500).json({error: error.message});
  res.json({data});
});

// 7. Restore todo from trash
app.patch('/api/todos/:id/restore', async (req, res) => {
  const {id} = req.params;

  const {data, error} = await supabase
    .from('todo')
    .update({isdeleted: false})
    .eq('id', id)
    .eq('user_email', req.userEmail)
    .select()
    .single();

  if (error) return res.status(500).json({error: error.message});
  res.json({data});
});

// 8. Hard delete todo
app.delete('/api/todos/:id', async (req, res) => {
  const {id} = req.params;

  const {error} = await supabase
    .from('todo')
    .delete()
    .eq('id', id)
    .eq('user_email', req.userEmail);

  if (error) return res.status(500).json({error: error.message});
  res.status(204).send();
});

if (process.env.NODE_ENV !== 'production') {
  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
}

module.exports = app;
